"""Rig the original Fortuner door islands without cutting their triangles.

blender --background --python rig_fortuner_doors.py -- input.glb output.glb
"""
from collections import defaultdict
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).parent))
from rig_scorpio_doors import marker, parent_at, prism


def island_sets(obj):
    positions = [obj.matrix_world @ v.co for v in obj.data.vertices]
    keys = [tuple(round(axis,4) for axis in point) for point in positions]
    faces = obj.data.polygons
    edges = defaultdict(list)
    for poly in faces:
        for index in poly.vertices:
            edges[(poly.material_index,keys[index])].append(poly.index)
    seen = set()
    for poly in faces:
        if poly.index in seen:
            continue
        indices = [poly.index]
        seen.add(poly.index)
        for index in indices:
            p = faces[index]
            for v in p.vertices:
                for adjacent in edges[(p.material_index, keys[v])]:
                    if adjacent not in seen:
                        seen.add(adjacent)
                        indices.append(adjacent)
        points = [positions[v] for i in indices for v in faces[i].vertices]
        bounds = [tuple(func(p[k] for p in points) for k in range(3)) for func in (min,max)]
        yield indices, bounds, obj.data.materials[poly.material_index].name


def retain_faces(obj, keep):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm,geom=[f for f in bm.faces if not keep(f.index)],context="FACES_ONLY")
    unused = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm,geom=unused,context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def belongs(bounds, material, side):
    lo,hi = bounds
    if (hi[0] if side<0 else -lo[0]) > -.54:
        return False
    if lo[1]<-.938 or hi[1]>.215 or lo[2]<.445 or hi[2]>1.785:
        return False
    # B-pillar applique is attached to the cabin, while the front sash spans the window.
    if hi[1]>.163 and lo[1]>.043 and hi[2]>1.50:
        return False
    return True


def build(input_path,output_path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(input_path))
    root=bpy.data.objects['veh_Fortuner']
    body=bpy.data.objects['body']
    collection=body.users_collection[0]
    islands=list(island_sets(body))
    used=set()
    for side,role in [(-1,'driver'),(1,'passenger')]:
        full=[faces for faces,bb,material in islands if belongs(bb,material,side)]
        panel=[faces for faces,bb,material in islands if belongs(bb,material,side) and
               'parts16SG' in material and bb[0][1]<-.79 and bb[1][1]>.12]
        glazing=[faces for faces,bb,material in islands if belongs(bb,material,side) and
                 bb[1][2]>1.63 and bb[0][1]<-.56 and bb[1][1]>.07]
        if not panel or not glazing:
            raise RuntimeError(f"No complete outer panel or window for the {role} door")
        selected={f for faces in full for f in faces}
        used.update(selected)
        pivot=bpy.data.objects.new('front_door_'+role,None)
        collection.objects.link(pivot)
        pivot.parent=root
        pivot.location=(side*.823,-.856,.88)
        bpy.context.view_layer.update()
        leaf=body.copy()
        leaf.data=body.data.copy()
        collection.objects.link(leaf)
        leaf.name='Fortuner door assembly '+role
        retain_faces(leaf,lambda i:i in selected)
        parent_at(leaf,pivot)

        for name,color in [('Fortuner charcoal door card',(.045,.034,.028,1)),('Fortuner pull trim',(.16,.132,.102,1))]:
            if not bpy.data.materials.get(name):
                mat=bpy.data.materials.new(name)
                mat.diffuse_color=color
                mat.roughness=.62
        card=prism('Fortuner inside door card',[(-.79,.56),(.146,.57),(.151,1.18),(-.76,1.185)],
                   side*.733,side*.790,collection,'Fortuner charcoal door card')
        pull=prism('Fortuner inner pull',[(-.55,1.025),(-.385,1.025),(-.382,1.068),(-.55,1.068)],
                   side*.703,side*.743,collection,'Fortuner pull trim')
        parent_at(card,pivot); parent_at(pull,pivot)
        marker('front_grip_outer_'+role,(side*.877,.010,1.117),pivot,collection)
        marker('front_grip_inner_'+role,(side*.677,-.47,1.05),pivot,collection)
        marker('front_door_back_'+role,(side*.86,.184,.925),pivot,collection)
        print(role,'complete door islands',len(full),'faces',len(selected))
    retain_faces(body,lambda i:i not in used)
    output_path.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(output_path),export_format='GLB',export_yup=True,
                             export_apply=True,export_cameras=False,export_lights=False)


if __name__=="__main__":
    start=sys.argv.index("--")+1
    build(Path(sys.argv[start]),Path(sys.argv[start+1]))
