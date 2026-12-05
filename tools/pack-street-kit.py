"""Create small browser modules sharing the exact texture bytes of the Blender exports."""
import hashlib
import json
from pathlib import Path
import struct

source = Path(__file__).resolve().parent / 'sources' / 'generated'
dest = Path(__file__).resolve().parents[1] / 'assets' / 'generated' / 'runtime'
dest.mkdir(exist_ok=True)
for name in ('thela', 'Nexon', 'Activa', 'Bullet'):
    raw = (source / (name + '.glb')).read_bytes()
    length = int.from_bytes(raw[12:16], 'little')
    doc = json.loads(raw[20:20 + length])
    original = raw[28 + length:]
    original_views = doc['bufferViews']
    images = set()
    for img in doc['images']:
        index = img.pop('bufferView')
        images.add(index)
        view = original_views[index]
        start = view.get('byteOffset', 0)
        data = original[start:start + view['byteLength']]
        key = hashlib.sha256(data).hexdigest()[:16] + '.jpg'
        (dest / key).write_bytes(data)
        img['uri'] = key
    output = bytearray()
    remap = {}
    doc['bufferViews'] = []
    for index, view in enumerate(original_views):
        if index in images:
            continue
        remap[index] = len(doc['bufferViews'])
        start = view.get('byteOffset', 0)
        view['byteOffset'] = len(output)
        output.extend(original[start:start + view['byteLength']])
        output.extend(bytes(-len(output) % 4))
        doc['bufferViews'].append(view)
    for accessor in doc['accessors']:
        if 'bufferView' in accessor:
            accessor['bufferView'] = remap[accessor['bufferView']]
    for mesh in doc['meshes']:
        for p in mesh['primitives']:
            ext = p['extensions']['KHR_draco_mesh_compression']
            ext['bufferView'] = remap[ext['bufferView']]
    doc['buffers'][0]['byteLength'] = len(output)
    header = json.dumps(doc, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    (dest / (name + '.glb')).write_bytes(struct.pack('<4sIIII', b'glTF', 2, 28 + len(header) + len(output),
                                                      len(header), 0x4e4f534a) + header
                                      + struct.pack('<II', len(output), 0x004e4942) + output)
