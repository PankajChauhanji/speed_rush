/* Static scenery batcher for Speed Rush.
 *
 * The race scene is built from thousands of small meshes (tunnel ribs, bridge
 * towers, stands, signs, parked cars, standing vehicles…). Each one costs a
 * draw call, a frustum test and a matrix update every frame. This merges every
 * static mesh that looks the same (same material settings) into one geometry
 * per world cell, then freezes the whole subtree so Three.js never touches its
 * matrices again. The picture is identical; the per-frame work is not.
 *
 *   StaticBatch.batch(root, { cell: 220, live: [mat, …] })
 *   StaticBatch.freeze(root)
 *
 * live: materials that are changed at run time (colour lerps, blinking). They
 * are never merged with look-alikes, so the instance being animated is the one
 * that gets drawn.
 */
window.StaticBatch = (function () {
  "use strict";

  function materialKey(mat, live) {
    if (live && live.has(mat)) return "live:" + mat.uuid;
    const parts = [
      mat.type,
      mat.color ? mat.color.getHexString() : "",
      mat.emissive ? mat.emissive.getHexString() : "",
      mat.emissiveIntensity,
      mat.map ? mat.map.uuid : "",
      mat.side,
      mat.roughness,
      mat.metalness,
      mat.opacity,
      mat.fog,
      mat.depthWrite,
      mat.depthTest,
      mat.vertexColors,
      mat.flatShading,
      mat.toneMapped,
      mat.transparent,
      mat.blending,
    ];
    return parts.join("|");
  }

  function attrKey(geo) {
    if (!geo.attributes.position || !geo.attributes.normal) return null;
    if (geo.morphAttributes && Object.keys(geo.morphAttributes).length) return null;
    // Vertex colours must survive merging (multi-colour props use them).
    return "pn" + (geo.attributes.uv ? "u" : "") + (geo.attributes.color ? "c" : "");
  }

  function hasNoBatchAncestor(obj, root) {
    let o = obj;
    while (o && o !== root) {
      if (!o.visible || (o.userData && o.userData.noBatch)) return true;
      o = o.parent;
    }
    return false;
  }

  function releaseArray() {
    this.array = null;
  }

  function mergeInto(entries, withUv, withColor) {
    let vCount = 0;
    let iCount = 0;
    entries.forEach(function (e) {
      const g = e.geo;
      vCount += g.attributes.position.count;
      iCount += g.index ? g.index.count : g.attributes.position.count;
    });
    const pos = new Float32Array(vCount * 3);
    const nor = new Float32Array(vCount * 3);
    const uv = withUv ? new Float32Array(vCount * 2) : null;
    const col = withColor ? new Float32Array(vCount * 3) : null;
    const IndexArray = vCount > 65535 ? Uint32Array : Uint16Array;
    const idx = new IndexArray(iCount);

    const v = new THREE.Vector3();
    const nm = new THREE.Matrix3();
    let vo = 0;
    let io = 0;
    entries.forEach(function (e) {
      const g = e.geo;
      const p = g.attributes.position;
      const n = g.attributes.normal;
      nm.getNormalMatrix(e.matrix);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(e.matrix);
        pos[(vo + i) * 3] = v.x;
        pos[(vo + i) * 3 + 1] = v.y;
        pos[(vo + i) * 3 + 2] = v.z;
        v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
        nor[(vo + i) * 3] = v.x;
        nor[(vo + i) * 3 + 1] = v.y;
        nor[(vo + i) * 3 + 2] = v.z;
      }
      if (uv) {
        const u = g.attributes.uv;
        for (let i = 0; i < p.count; i++) {
          uv[(vo + i) * 2] = u.getX(i);
          uv[(vo + i) * 2 + 1] = u.getY(i);
        }
      }
      if (col) {
        const c = g.attributes.color;
        for (let i = 0; i < p.count; i++) {
          col[(vo + i) * 3] = c.getX(i);
          col[(vo + i) * 3 + 1] = c.getY(i);
          col[(vo + i) * 3 + 2] = c.getZ(i);
        }
      }
      const flip = e.matrix.determinant() < 0; // mirrored: keep faces outward
      const src = g.index;
      const n3 = src ? src.count : p.count;
      for (let i = 0; i < n3; i += 3) {
        const a = src ? src.getX(i) : i;
        const b = src ? src.getX(i + 1) : i + 1;
        const c = src ? src.getX(i + 2) : i + 2;
        idx[io++] = vo + a;
        idx[io++] = vo + (flip ? c : b);
        idx[io++] = vo + (flip ? b : c);
      }
      vo += p.count;
    });

    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    if (uv) out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    if (col) out.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    out.computeBoundingSphere();
    out.computeBoundingBox();
    // Once on the GPU the JS copy is dead weight (nothing reads it back:
    // culling uses the bounding sphere computed above). Free it.
    Object.keys(out.attributes).forEach(function (name) {
      out.attributes[name].onUpload(releaseArray);
    });
    out.index.onUpload(releaseArray);
    return out;
  }

  /* Merge static meshes under ``root`` (in root-local space). Returns stats. */
  function batch(root, opts) {
    opts = opts || {};
    const cell = opts.cell || Infinity;
    const live = new Set(opts.live || []);
    root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const buckets = new Map();
    const center = new THREE.Vector3();
    let before = 0;

    root.traverse(function (obj) {
      if (!obj.isMesh || obj.isInstancedMesh || obj.isSkinnedMesh) return;
      if (Array.isArray(obj.material) || !obj.geometry) return;
      if (hasNoBatchAncestor(obj, root)) return;
      const ak = attrKey(obj.geometry);
      if (!ak) return;
      before++;
      const matrix = new THREE.Matrix4().multiplyMatrices(rootInv, obj.matrixWorld);
      if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
      center.copy(obj.geometry.boundingSphere.center).applyMatrix4(matrix);
      const cellKey = cell === Infinity ? "0" : Math.floor(center.x / cell) + "," + Math.floor(center.z / cell);
      const key = materialKey(obj.material, live) + "#" + ak + "#" + cellKey;
      let b = buckets.get(key);
      if (!b) {
        b = { material: obj.material, uv: ak.indexOf("u") >= 0, color: ak.indexOf("c") >= 0, entries: [] };
        buckets.set(key, b);
      }
      b.entries.push({ obj: obj, geo: obj.geometry, matrix: matrix });
    });

    let after = 0;
    buckets.forEach(function (b) {
      if (b.entries.length < 2) {
        after++;
        return; // nothing to gain
      }
      const merged = new THREE.Mesh(mergeInto(b.entries, b.uv, b.color), b.material);
      merged.name = "static-batch";
      b.entries.forEach(function (e) {
        if (e.obj.parent) e.obj.parent.remove(e.obj);
      });
      root.add(merged);
      after++;
    });

    pruneEmptyGroups(root);
    return { before: before, after: after };
  }

  function pruneEmptyGroups(root) {
    const empty = [];
    root.traverse(function (o) {
      if (o !== root && !o.isMesh && !o.isLight && !o.isSprite && !(o.userData && o.userData.keep) && o.children.length === 0) empty.push(o);
    });
    empty.forEach(function (o) {
      if (o.parent) o.parent.remove(o);
    });
    if (empty.length) pruneEmptyGroups(root);
  }

  /* Compute matrices once and stop Three.js from recomputing them every frame. */
  function freeze(root, keepRootLive) {
    root.updateMatrixWorld(true);
    root.traverse(function (o) {
      if (o === root && keepRootLive) return;
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    });
    root.updateMatrixWorld(true);
    if (!keepRootLive) root.matrixWorldAutoUpdate = false;
  }

  return { batch: batch, freeze: freeze };
})();
