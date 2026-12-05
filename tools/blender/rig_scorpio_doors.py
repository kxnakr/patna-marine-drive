"""Export front-door assemblies from the editable Scorpio Classic body refit.

blender -b Scorpio_Classic_S11_Body_Refit.blend --python rig_scorpio_doors.py -- /path/to/assets/models/cars
"""
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

# Longitudinal position and height from the source side panel seams and window surround.
OUTLINE = [
    (-.857,.503), (.182,.503), (.191,1.205), (.194,1.769),
    (.164,1.793), (-.413,1.793), (-.449,1.774), (-.880,1.238),
    (-.887,.558),
]
INNER_PANEL = [(-.802,.56), (.150,.56), (.158,1.185), (-.823,1.185)]
PARTS = (
    "glass_side{side}0", "trim_win{side}0", "handle{side}0", "handle_base{side}0",
    "int_door_arm{side}0", "decal{side}0", "decal_txt{side}",
    "orvm_arm{side}", "orvm_glass{side}", "orvm_head{side}", "orvm_ind{side}", "orvm_sail{side}",
)


def select(objects, active=None):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    if active:
        bpy.context.view_layer.objects.active = active


def copy(obj, coll):
    result = obj.copy()
    result.data = obj.data.copy()
    coll.objects.link(result)
    result.parent = None
    result.matrix_world = obj.matrix_world.copy()
    return result


def join(name, objects):
    if len(objects) > 1:
        select(objects, objects[0])
        bpy.ops.object.join()
    objects[0].name = name
    return objects[0]


def mesh(name, vertices, faces, collection, material=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    if material:
        data.materials.append(bpy.data.materials[material])
    obj = bpy.data.objects.new(name, data)
    collection.objects.link(obj)
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(data)
    bm.free()
    return obj


def prism(name, outline, inner, outer, collection, material=None):
    n = len(outline)
    vertices = [(x,y,z) for x in (inner,outer) for y,z in outline]
    faces = [tuple(range(n-1,-1,-1)),tuple(range(n,n*2))]
    faces.extend((i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n))
    return mesh(name, vertices, faces, collection, material)


def aperture(side, clearance, collection):
    # The aperture adds the shut-line gap around the shaped, rigid panel.
    points = [Vector(p) for p in OUTLINE]
    center = sum(points,Vector((0,0))) / len(points)
    expanded = [p + (p-center).normalized() * clearance for p in points]
    return prism("Door profile", expanded, side*.744, side*1.17, collection, "gloss_black")


def boolean(obj, cutter, operation):
    before = len(obj.data.polygons)
    modifier = obj.modifiers.new("Door metalwork", "BOOLEAN")
    modifier.object = cutter
    modifier.solver = 'EXACT'
    modifier.operation = operation
    modifier.material_mode = 'TRANSFER'
    select([obj], obj)
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    after = len(obj.data.polygons)
    if not after or (operation == 'DIFFERENCE' and after == before):
        raise RuntimeError(f"{operation} did not produce a usable panel for {obj.name} ({before} → {after})")


def belt_strip(obj, y, front):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.bisect_plane(bm, geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
        dist=.00001, plane_co=(0,y,0), plane_no=(0,1,0), clear_outer=front, clear_inner=not front)
    bm.to_mesh(obj.data)
    bm.free()


def parent_at(obj, parent):
    matrix = obj.matrix_world.copy()
    obj.parent = parent
    obj.matrix_world = matrix


def marker(name, position, parent, collection):
    obj = bpy.data.objects.new(name,None)
    collection.objects.link(obj)
    obj.location = position
    parent_at(obj,parent)
    return obj


def reduce(obj, ratio):
    mod = obj.modifiers.new("Vehicle LOD","DECIMATE")
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    select([obj], obj)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def export(directory, lod):
    coll = bpy.data.collections.new("DoorRigExport")
    bpy.context.scene.collection.children.link(coll)
    root = bpy.data.objects.new("veh_ScorpioS11",None)
    coll.objects.link(root)
    sources = {}
    interior_door = {"int_door_armL0", "int_door_armR0"}
    for name in ("S11","INT"):
        for obj in bpy.data.collections[name].objects:
            if obj.type != "MESH":
                continue
            if lod and name == "INT" and obj.name not in interior_door:
                continue
            if lod and (obj.name.startswith(("chassis","axle","diff","exhaust","antenna","tl_","hl_cup","lens_proj","step","decal_txt","badge","wiper")) or "nut" in obj.name):
                continue
            sources[obj.name] = copy(obj, coll)
    movable = set()
    for side,label,suffix in [(-1,"L","driver"),(1,"R","passenger")]:
        # Separate the lower sheet metal and the entire front window surround in the source mesh.
        leaf_cutter = aperture(side,-.004,coll)
        frame_cutter = aperture(side,.005,coll)
        panels = []
        for name in ("body_lower","body_gh"):
            body = sources[name]
            piece = copy(body,coll)
            boolean(piece,leaf_cutter,"INTERSECT")
            boolean(body,frame_cutter,"DIFFERENCE")
            panels.append(piece)
        bpy.data.objects.remove(leaf_cutter,do_unlink=True)
        bpy.data.objects.remove(frame_cutter,do_unlink=True)

        for pattern in PARTS:
            key = pattern.format(side=label)
            if key in sources:
                movable.add(key)
                panels.append(sources[key])
        belt = sources[f"belt{label}"]
        front = copy(belt,coll)
        belt_strip(front,.177,True)
        belt_strip(belt,.186,False)
        panels.append(front)
        panels.append(prism("Inner molded door card", INNER_PANEL, side*.775,side*.828,coll,"int_beige"))
        # The interior pull is separate from the padded arm rest. Its mounting pads meet the door card.
        panels.append(prism("Interior release bezel", [(-.63,1.035),(-.459,1.035),(-.459,1.114),(-.63,1.114)],
                            side*.762,side*.783,coll,"int_black"))
        panels.append(prism("Interior release lever", [(-.607,1.059),(-.490,1.059),(-.490,1.084),(-.607,1.084)],
                            side*.748,side*.763,coll,"int_silver"))
        pivot = bpy.data.objects.new(f"s11_door_{suffix}",None)
        coll.objects.link(pivot)
        pivot.location = (side*.892,-.886,.86)
        pivot.parent = root
        bpy.context.view_layer.update()
        surface = join(f"s11_door_assembly_{suffix}",panels)
        parent_at(surface,pivot)
        if lod:
            reduce(surface,.72)
        handle_source = bpy.data.collections['S11'].objects[f'handle{label}0']
        handle_middle = sum((handle_source.matrix_world@Vector(v) for v in handle_source.bound_box),Vector()) / 8
        # Pin the palm outside the outer face of the pull so fingers can wrap the modeled bar.
        handle_middle.x = side * .913
        marker(f"s11_grip_outer_{suffix}", handle_middle, pivot, coll)
        marker(f"s11_grip_inner_{suffix}", (side*.721,-.552,1.073), pivot, coll)
        marker(f"s11_door_back_{suffix}", (side*.872,.184,.94), pivot, coll)

    groups = {"body_ScorpioS11":[], "head_ScorpioS11":[], "tail_ScorpioS11":[], "int_cabin":[]}
    for name,obj in sources.items():
        if name in movable:
            continue
        if name.startswith(("wheel","int_wheel_")):
            parent_at(obj,root)
            obj.name = name.split('.')[0]
            if lod and name.startswith("wheel"):
                reduce(obj,.16)
            continue
        group = {"head":"head_ScorpioS11","tail":"tail_ScorpioS11","int":"int_cabin"}.get(name.split('_')[0],"body_ScorpioS11")
        groups[group].append(obj)
    for name,objects in groups.items():
        if not objects:
            continue
        assembled = join(name,objects)
        parent_at(assembled,root)
        if lod and name == "body_ScorpioS11":
            reduce(assembled,.42)
    filepath = directory / ("" if lod else "hi") / "ScorpioS11.glb"
    filepath.parent.mkdir(parents=True,exist_ok=True)
    select(list(coll.objects),root)
    bpy.ops.export_scene.gltf(filepath=str(filepath),export_format="GLB",use_selection=True,
                              export_yup=True,export_apply=True,export_cameras=False,export_lights=False)
    for obj in list(coll.objects):
        bpy.data.objects.remove(obj,do_unlink=True)
    bpy.data.collections.remove(coll)


if __name__ == "__main__":
    output = Path(sys.argv[sys.argv.index("--")+1])
    export(output, False)
    export(output, True)
