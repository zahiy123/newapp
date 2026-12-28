"""
glb_slim — shrinks an exported coach glb WITHOUT changing a single pose.

The Blender exporter writes, for every clip, a translation / rotation / scale channel for EVERY node (58 for the
MPFB rig) — even when the value never moves and equals the node's rest value (the fingers, the scale, the
translation of every bone but the root). 298 clips × 174 channels = 16k accessors: the JSON alone was 7.4 MB.
A channel is removed only when ALL its keys equal the node's rest value (within 1e-4) — three.js then leaves
the node at its rest TRS, which is exactly that value. The binary chunk is then rebuilt compactly.

  python blender/glb_slim.py in.glb out.glb
"""
import json, struct, sys

def read_glb(path):
    b = open(path, 'rb').read()
    assert b[:4] == b'glTF'
    off, js, bin_ = 12, None, b''
    while off < len(b):
        ln, typ = struct.unpack('<II', b[off:off + 8]); chunk = b[off + 8:off + 8 + ln]
        if typ == 0x4E4F534A: js = json.loads(chunk)
        elif typ == 0x004E4942: bin_ = chunk
        off += 8 + ln
    return js, bin_

COMP = {5126: ('f', 4), 5123: ('H', 2), 5125: ('I', 4), 5121: ('B', 1), 5122: ('h', 2), 5120: ('b', 1)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def values(j, bin_, ai):
    a = j['accessors'][ai]; v = j['bufferViews'][a['bufferView']]
    fmt, sz = COMP[a['componentType']]; n = NCOMP[a['type']]
    start = v.get('byteOffset', 0) + a.get('byteOffset', 0); stride = v.get('byteStride', sz * n)
    return [struct.unpack_from('<' + fmt * n, bin_, start + i * stride) for i in range(a['count'])]

def slim(j, bin_, eps=1e-4):
    rest = {}
    for i, nd in enumerate(j['nodes']):
        rest[(i, 'translation')] = tuple(nd.get('translation', (0, 0, 0)))
        rest[(i, 'rotation')] = tuple(nd.get('rotation', (0, 0, 0, 1)))
        rest[(i, 'scale')] = tuple(nd.get('scale', (1, 1, 1)))
    kept_ch = dropped = 0
    for an in j['animations']:
        keep_ch, used_s = [], set()
        for ch in an['channels']:
            s = an['samplers'][ch['sampler']]; key = (ch['target']['node'], ch['target']['path'])
            r = rest.get(key)
            vals = values(j, bin_, s['output']) if r is not None else None
            const_rest = r is not None and all(all(abs(x - y) < eps for x, y in zip(v, r)) or
                                               (key[1] == 'rotation' and all(abs(x + y) < eps for x, y in zip(v, r))) for v in vals)
            if const_rest: dropped += 1; continue
            keep_ch.append(ch); used_s.add(ch['sampler'])
        remap = {old: new for new, old in enumerate(sorted(used_s))}
        an['samplers'] = [an['samplers'][i] for i in sorted(used_s)]
        for ch in keep_ch: ch['sampler'] = remap[ch['sampler']]
        an['channels'] = keep_ch; kept_ch += len(keep_ch)
    # the accessors still referenced
    live = set()
    for m in j.get('meshes', []):
        for p in m['primitives']:
            live.update(p['attributes'].values())
            if 'indices' in p: live.add(p['indices'])
            for t in p.get('targets', []): live.update(t.values())
    for s in j.get('skins', []):
        if 'inverseBindMatrices' in s: live.add(s['inverseBindMatrices'])
    for an in j['animations']:
        for s in an['samplers']: live.update([s['input'], s['output']])
    amap = {old: new for new, old in enumerate(sorted(live))}
    acc = [j['accessors'][i] for i in sorted(live)]
    for m in j.get('meshes', []):
        for p in m['primitives']:
            p['attributes'] = {k: amap[v] for k, v in p['attributes'].items()}
            if 'indices' in p: p['indices'] = amap[p['indices']]
            for t in p.get('targets', []):
                for k in t: t[k] = amap[t[k]]
    for s in j.get('skins', []):
        if 'inverseBindMatrices' in s: s['inverseBindMatrices'] = amap[s['inverseBindMatrices']]
    for an in j['animations']:
        for s in an['samplers']: s['input'] = amap[s['input']]; s['output'] = amap[s['output']]
    j['accessors'] = acc
    # the buffer views still referenced (accessors + images), the binary rebuilt 4-byte aligned
    lv = sorted({a['bufferView'] for a in acc if 'bufferView' in a} | {im['bufferView'] for im in j.get('images', []) if 'bufferView' in im})
    vmap, out, views = {}, bytearray(), []
    for new, old in enumerate(lv):
        v = dict(j['bufferViews'][old]); data = bin_[v.get('byteOffset', 0): v.get('byteOffset', 0) + v['byteLength']]
        while len(out) % 4: out.append(0)
        v['byteOffset'] = len(out); v['buffer'] = 0; out += data; views.append(v); vmap[old] = new
    for a in acc:
        if 'bufferView' in a: a['bufferView'] = vmap[a['bufferView']]
    for im in j.get('images', []):
        if 'bufferView' in im: im['bufferView'] = vmap[im['bufferView']]
    j['bufferViews'] = views
    while len(out) % 4: out.append(0)
    j['buffers'] = [{'byteLength': len(out)}]
    return j, bytes(out), kept_ch, dropped

def write_glb(path, j, bin_):
    js = json.dumps(j, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    total = 12 + 8 + len(js) + 8 + len(bin_)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(bin_), 0x004E4942)); f.write(bin_)

if __name__ == '__main__':
    src, dst = sys.argv[1], sys.argv[2]
    j, b = read_glb(src); before = len(open(src, 'rb').read())
    j, b, kept, dropped = slim(j, b)
    write_glb(dst, j, b)
    after = len(open(dst, 'rb').read())
    print(f'glb_slim: {before / 1e6:.2f} MB -> {after / 1e6:.2f} MB | channels kept {kept}, dropped {dropped} (constant at the rest value)')
