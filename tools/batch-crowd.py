"""Batch the original skinned avatars into fewer draw calls. Requires Pillow and NumPy."""
import io
import json
import math
from pathlib import Path
import struct

import numpy as np
from PIL import Image

MODELS = Path(__file__).resolve().parents[1] / 'assets' / 'models'
DTYPES = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
CHANNELS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
TILE, PAD = 512, 8


def batch(source):
    raw = source.read_bytes()
    size, = struct.unpack_from('<I', raw, 12)
    doc = json.loads(raw[20:20 + size])
    buffer = bytearray(raw[28 + size:])

    def view_bytes(view):
        begin = view.get('byteOffset', 0)
        return buffer[begin:begin + view['byteLength']]

    def new_view(data):
        index = len(doc['bufferViews'])
        doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(buffer), 'byteLength': len(data)})
        buffer.extend(data)
        buffer.extend(bytes(-len(buffer) % 4))
        return index

    def array(index):
        a = doc['accessors'][index]
        view = doc['bufferViews'][a['bufferView']]
        dtype, channels = np.dtype(DTYPES[a['componentType']]), CHANNELS[a['type']]
        return np.ndarray((a['count'], channels), dtype, bytes(view_bytes(view)), a.get('byteOffset', 0),
                          strides=(view.get('byteStride', dtype.itemsize * channels), dtype.itemsize))

    def new_accessor(data, kind, component, normalized=False):
        index = len(doc['accessors'])
        data = data.astype(DTYPES[component], copy=False)
        accessor = dict(bufferView=new_view(data.tobytes()), count=len(data), type=kind, componentType=component)
        if normalized:
            accessor['normalized'] = True
        if kind == 'VEC3':
            accessor.update(min=data.min(axis=0).tolist(), max=data.max(axis=0).tolist())
        doc['accessors'].append(accessor)
        return index

    def image_at(texture, fallback):
        if not texture:
            return np.full((TILE, TILE, 3), fallback, dtype='uint8')
        image = doc['images'][doc['textures'][texture['index']]['source']]
        with Image.open(io.BytesIO(view_bytes(doc['bufferViews'][image['bufferView']]))) as im:
            if max(im.size) > TILE:
                raise ValueError(f'{source.name}: source texture exceeds atlas tile')
            return np.asarray(im.convert('RGB').resize((TILE, TILE), Image.Resampling.BILINEAR))

    parts = []
    for index, node in enumerate(doc['nodes']):
        if 'skin' not in node:
            continue
        primitive, = doc['meshes'][node['mesh']]['primitives']
        mat = doc['materials'][primitive['material']]
        uv = array(primitive['attributes']['TEXCOORD_0'])
        # Alpha-tested hair, glasses and repeating garments keep their original material.
        if mat.get('alphaMode', 'OPAQUE') != 'OPAQUE' or uv.min() < -.001 or uv.max() > 1.001:
            continue
        if any(k in mat for k in ['extensions', 'occlusionTexture', 'emissiveTexture']):
            continue
        parts.append((index, primitive, mat))

    # The supplied avatars use one skin and identity transforms on sibling mesh nodes.
    nodes = [doc['nodes'][i] for i, _, _ in parts]
    parents = {child: i for i, n in enumerate(doc['nodes']) for child in n.get('children', [])}
    assert len({parents.get(i) for i, _, _ in parts}) == len({n['skin'] for n in nodes}) == 1
    assert all(not any(k in n for k in ['matrix', 'rotation', 'translation', 'scale']) for n in nodes)
    cols = math.ceil(math.sqrt(len(parts)))
    rows = math.ceil(len(parts) / cols)
    pitch = TILE + 2 * PAD
    maps = [Image.new('RGB', (cols * pitch, rows * pitch), color) for color in
            [(100, 100, 100), (128, 128, 255), (255, 255, 0)]]
    attributes, indices, vertices = {}, [], 0
    for i, (_, primitive, mat) in enumerate(parts):
        pbr = mat['pbrMetallicRoughness']
        base = image_at(pbr.get('baseColorTexture'), 255) / 255
        linear = np.where(base <= .04045, base / 12.92, ((base + .055) / 1.055) ** 2.4)
        linear *= pbr.get('baseColorFactor', [1, 1, 1, 1])[:3]
        base = 255 * np.where(linear <= .0031308, 12.92 * linear, 1.055 * linear ** (1 / 2.4) - .055)
        normal = image_at(mat.get('normalTexture'), (128, 128, 255)).astype(float)
        normal[:, :, :2] = (normal[:, :, :2] - 127.5) * mat.get('normalTexture', {}).get('scale', 1) + 127.5
        surface = image_at(pbr.get('metallicRoughnessTexture'), 255).astype(float)
        surface[:, :, 1] *= pbr.get('roughnessFactor', 1)
        surface[:, :, 2] *= pbr.get('metallicFactor', 1)
        origin = ((i % cols) * pitch, (i // cols) * pitch)
        for atlas, values in zip(maps, [base, normal, surface]):
            padded = np.pad(np.rint(values).clip(0, 255).astype('uint8'), ((PAD, PAD), (PAD, PAD), (0, 0)), mode='edge')
            atlas.paste(Image.fromarray(padded), origin)
        for key, acc in primitive['attributes'].items():
            data = array(acc)
            if key == 'TEXCOORD_0':
                data = (data.clip(0, 1) * TILE + np.array(origin) + PAD) / np.array(maps[0].size)
            attributes.setdefault(key, []).append(data)
        indices.append(array(primitive['indices']).astype('uint32') + vertices)
        vertices += len(attributes['POSITION'][-1])

    mat_index = len(doc['materials'])
    texture_indices = []
    for name, atlas in zip(['Albedo', 'Normal', 'Surface'], maps):
        stream = io.BytesIO()
        atlas.save(stream, 'JPEG', quality=96, subsampling=0, optimize=True)
        texture_indices.append(len(doc['textures']))
        doc['textures'].append({'source': len(doc['images'])})
        doc['images'].append({'name': name, 'mimeType': 'image/jpeg', 'bufferView': new_view(stream.getvalue())})
    albedo, normal, rough = texture_indices
    doc['materials'].append({'name': 'Crowd atlas', 'doubleSided': True, 'normalTexture': {'index': normal},
                             'pbrMetallicRoughness': {'baseColorTexture': {'index': albedo},
                                                      'metallicRoughnessTexture': {'index': rough}}})
    merged = {}
    for key, arrays in attributes.items():
        sources = [doc['accessors'][p['attributes'][key]] for _, p, _ in parts]
        formats = {(a['type'], a['componentType'], a.get('normalized', False)) for a in sources}
        assert len(formats) == 1
        merged[key] = new_accessor(np.concatenate(arrays), *formats.pop())
    index = new_accessor(np.concatenate(indices), 'SCALAR', 5123 if vertices <= 65535 else 5125)
    for n in nodes[1:]:
        del n['mesh'], n['skin']
    doc['meshes'][nodes[0]['mesh']] = {'primitives': [{'attributes': merged, 'indices': index, 'material': mat_index}]}

    def compact(table, refs):
        used = sorted({owner[key] for owner, key in refs})
        remap = {old: new for new, old in enumerate(used)}
        doc[table] = [doc[table][i] for i in used]
        for owner, key in refs:
            owner[key] = remap[owner[key]]

    compact('meshes', [(n, 'mesh') for n in doc['nodes'] if 'mesh' in n])
    primitives = [p for m in doc['meshes'] for p in m['primitives']]
    compact('materials', [(p, 'material') for p in primitives])
    textures = [v for m in doc['materials'] for owner in [m, m['pbrMetallicRoughness']]
                for v in owner.values() if isinstance(v, dict) and 'index' in v]
    compact('textures', [(v, 'index') for v in textures])
    compact('images', [(t, 'source') for t in doc['textures']])
    accessor_refs = [(p['attributes'], k) for p in primitives for k in p['attributes']]
    accessor_refs.extend((p, 'indices') for p in primitives)
    accessor_refs.extend((s, 'inverseBindMatrices') for s in doc['skins'])
    for anim in doc.get('animations', []):
        accessor_refs.extend((s, k) for s in anim['samplers'] for k in ['input', 'output'])
    compact('accessors', accessor_refs)
    compact('bufferViews', [(v, 'bufferView') for v in doc['images'] + doc['accessors']])
    output = bytearray()
    for view in doc['bufferViews']:
        data = view_bytes(view)
        view['byteOffset'] = len(output)
        output.extend(data)
        output.extend(bytes(-len(output) % 4))
    doc['buffers'] = [{'byteLength': len(output)}]
    header = json.dumps(doc, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    target = MODELS / 'crowd' / source.name
    target.parent.mkdir(exist_ok=True)
    target.write_bytes(struct.pack('<4sIIII', b'glTF', 2, 28 + len(header) + len(output), len(header), 0x4e4f534a)
                       + header + struct.pack('<II', len(output), 0x004e4942) + output)
    print(source.stem, len(parts), 'opaque parts batched')


if __name__ == '__main__':
    for family in ['man_*.glb', 'woman_*.glb', 'teen.glb']:
        for source in sorted(MODELS.glob(family)):
            batch(source)
