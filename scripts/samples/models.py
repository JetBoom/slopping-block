"""Generate sample low-poly glTF (.glb) models with Blender (headless).

Run from the project root:

    & "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --factory-startup --python scripts/samples/models.py

Optional preview renders (never written into samples/):

    ... --python scripts/samples/models.py -- --preview-dir <some temp dir>

Outputs:
    samples/models/props/crate.glb
    samples/models/props/barrel.glb
    samples/models/nature/mushroom.glb

Conventions: Blender Z-up meters; every model is centered on the origin in X/Y
and rests on the ground plane (min Z = 0), which becomes Y = 0 in glTF (Y-up).
Materials are plain Principled BSDF base colors so they read well in three.js.
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

# --------------------------------------------------------------------------
# Paths / args
# --------------------------------------------------------------------------

try:
    SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
    ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
except NameError:  # pragma: no cover - fallback when __file__ is unavailable
    ROOT = os.getcwd()

OUT_DIR = os.path.join(ROOT, "samples", "models")

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
PREVIEW_DIR = None
if "--preview-dir" in argv:
    PREVIEW_DIR = os.path.abspath(argv[argv.index("--preview-dir") + 1])


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, color, roughness=0.6, metallic=0.0):
    """Principled BSDF material with a flat base color (linear RGB)."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    if mat.node_tree is None:  # older Blender versions
        mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        out = next((n for n in nodes if n.type == "OUTPUT_MATERIAL"), None)
        if out is None:
            out = nodes.new("ShaderNodeOutputMaterial")
        mat.node_tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    rgba = (color[0], color[1], color[2], 1.0)
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    # Viewport / solid-mode color too.
    mat.diffuse_color = rgba
    mat.roughness = roughness
    mat.metallic = metallic
    return mat


def new_object(name, mesh):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def set_material(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def add_box(name, size, location=(0, 0, 0), rotation=(0, 0, 0), mat=None):
    """Axis-aligned box mesh object of the given (x, y, z) size."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj = new_object(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    if mat:
        set_material(obj, mat)
    return obj


def add_lathe(name, profile, segments, face_mats=None, mats=()):
    """Revolve a (radius, z) profile around Z.

    Points with radius 0 collapse to a single pole vertex.
    face_mats(seg_index, ring_index) -> material slot index for each face band.
    """
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r <= 1e-9:
            rings.append([bm.verts.new((0.0, 0.0, z))])
        else:
            ring = []
            for s in range(segments):
                a = 2.0 * math.pi * s / segments
                ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
            rings.append(ring)
    for i in range(len(rings) - 1):
        a_ring, b_ring = rings[i], rings[i + 1]
        for s in range(segments):
            s2 = (s + 1) % segments
            if len(a_ring) == 1 and len(b_ring) == 1:
                continue
            if len(a_ring) == 1:
                verts = (a_ring[0], b_ring[s2], b_ring[s])
            elif len(b_ring) == 1:
                verts = (a_ring[s], a_ring[s2], b_ring[0])
            else:
                verts = (a_ring[s], a_ring[s2], b_ring[s2], b_ring[s])
            face = bm.faces.new(verts)
            if face_mats:
                face.material_index = face_mats(s, i)
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = new_object(name, mesh)
    for m in mats:
        obj.data.materials.append(m)
    return obj


def add_uv_sphere(name, radius, segments=12, rings=6, mat=None):
    # Built as a lathe rather than bmesh.ops.create_uvsphere, whose face order is
    # not stable between runs in Blender 5.3 (would make the .glb bytes vary).
    profile = [(radius * math.sin(math.pi * i / rings), -radius * math.cos(math.pi * i / rings))
               for i in range(rings + 1)]
    profile[0] = (0.0, -radius)
    profile[-1] = (0.0, radius)
    return add_lathe(name, profile, segments, mats=(mat,) if mat else ())


def join(objects, name):
    """Merge objects into one mesh object, in list order.

    Done with bmesh rather than bpy.ops.object.join() so the face order is explicit
    and the exported .glb is byte-identical between runs.
    """
    bpy.context.view_layer.update()  # make matrix_world current
    mats = []
    bm = bmesh.new()
    for o in objects:
        tmp = o.data.copy()
        tmp.transform(o.matrix_world)
        remap = []
        for m in o.data.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        for p in tmp.polygons:
            p.material_index = remap[p.material_index] if remap else 0
        bm.from_mesh(tmp)  # appends to existing bmesh geometry
        bpy.data.meshes.remove(tmp)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in mats:
        mesh.materials.append(m)
    for o in objects:
        old = o.data
        bpy.data.objects.remove(o)
        if old.users == 0:
            bpy.data.meshes.remove(old)
    return new_object(name, mesh)


def apply_transforms(obj):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def ground_and_center(obj):
    """Move geometry so bbox is centered in X/Y and min Z == 0; origin at (0,0,0)."""
    apply_transforms(obj)
    xs = [v.co.x for v in obj.data.vertices]
    ys = [v.co.y for v in obj.data.vertices]
    zs = [v.co.z for v in obj.data.vertices]
    offset = Vector((-(min(xs) + max(xs)) / 2, -(min(ys) + max(ys)) / 2, -min(zs)))
    obj.data.transform(Matrix.Translation(offset))
    obj.data.update()
    obj.location = (0, 0, 0)


def smooth_by_angle(obj, degrees):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(degrees))
    except Exception:  # older API fallback
        for p in obj.data.polygons:
            p.use_smooth = True


def add_bevel(obj, width, segments=1, angle=40):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle)
    mod.harden_normals = False
    return mod


def export_glb(obj, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,  # apply modifiers (bevels)
        export_yup=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )
    print(f"[models] wrote {path} ({os.path.getsize(path)} bytes)")


# --------------------------------------------------------------------------
# Models
# --------------------------------------------------------------------------

def build_crate():
    """1 m wooden crate: plank body, dark frame on all edges, diagonal braces."""
    plank_a = make_material("Crate_PlankLight", (0.42, 0.24, 0.10), roughness=0.75)
    plank_b = make_material("Crate_PlankMid", (0.33, 0.18, 0.075), roughness=0.75)
    frame = make_material("Crate_Frame", (0.16, 0.085, 0.035), roughness=0.8)
    core = make_material("Crate_Core", (0.05, 0.03, 0.015), roughness=0.9)

    S = 1.0            # outer size
    beam = 0.1         # frame beam thickness
    half = S / 2
    parts = []

    # Dark core so the gaps between planks read as seams.
    parts.append(add_box("core", (0.9, 0.9, 0.9), (0, 0, half), mat=core))

    # Horizontal planks stacked on the 4 sides (as 4 ring slabs).
    n_planks = 4
    gap = 0.014
    inner = S - 2 * beam
    plank_h = (inner - gap * (n_planks - 1)) / n_planks
    body = 0.94
    for i in range(n_planks):
        z = beam + plank_h / 2 + i * (plank_h + gap)
        mat = plank_a if i % 2 == 0 else plank_b
        parts.append(add_box(f"plank{i}", (body, body, plank_h), (0, 0, z), mat=mat))
    # Top / bottom lids made of planks running along X, recessed 1.5 cm below the
    # frame so no visible faces are coplanar (avoids z-fighting / shadow acne).
    n_lid = 4
    lid_w = (inner - gap * (n_lid - 1)) / n_lid
    lid_t = 0.05
    recess = 0.015
    for k, zc in enumerate((S - recess - lid_t / 2, recess + lid_t / 2)):
        for i in range(n_lid):
            y = -inner / 2 + lid_w / 2 + i * (lid_w + gap)
            mat = plank_a if (i + k) % 2 == 0 else plank_b
            parts.append(add_box(f"lid{k}_{i}", (inner + 0.02, lid_w, lid_t), (0, y, zc), mat=mat))

    # Frame beams on all 12 edges.
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(add_box("post", (beam, beam, S),
                                 (sx * (half - beam / 2), sy * (half - beam / 2), half), mat=frame))
    for sz in (beam / 2, S - beam / 2):
        for sy in (-1, 1):
            parts.append(add_box("railx", (S - 2 * beam, beam, beam),
                                 (0, sy * (half - beam / 2), sz), mat=frame))
        for sx in (-1, 1):
            parts.append(add_box("raily", (beam, S - 2 * beam, beam),
                                 (sx * (half - beam / 2), 0, sz), mat=frame))

    # Diagonal braces on the four sides (outer face 1 cm inside the frame face).
    diag = inner * math.sqrt(2) - 0.02
    depth = 0.035
    off = half - 0.01 - depth / 2
    angle = math.radians(45)
    parts.append(add_box("brace+y", (diag, depth, beam * 0.9), (0, off, half), (0, angle, 0), mat=frame))
    parts.append(add_box("brace-y", (diag, depth, beam * 0.9), (0, -off, half), (0, -angle, 0), mat=frame))
    parts.append(add_box("brace+x", (depth, diag, beam * 0.9), (off, 0, half), (angle, 0, 0), mat=frame))
    parts.append(add_box("brace-x", (depth, diag, beam * 0.9), (-off, 0, half), (-angle, 0, 0), mat=frame))

    obj = join(parts, "Crate")
    ground_and_center(obj)
    add_bevel(obj, 0.008, segments=1)
    return obj


def build_barrel():
    """~1.2 m barrel: bulged staves (two wood tones), recessed lids, 4 iron bands."""
    stave_a = make_material("Barrel_StaveLight", (0.36, 0.19, 0.075), roughness=0.7)
    stave_b = make_material("Barrel_StaveDark", (0.27, 0.135, 0.05), roughness=0.7)
    lid = make_material("Barrel_Lid", (0.22, 0.11, 0.04), roughness=0.8)
    iron = make_material("Barrel_Iron", (0.07, 0.07, 0.075), roughness=0.45, metallic=0.9)

    H = 1.2
    r_end, r_mid = 0.36, 0.43
    seg = 24

    def radius(z):
        return r_end + (r_mid - r_end) * math.sin(math.pi * z / H)

    # Profile from bottom center, up the outer wall, over the rim and into the top lid.
    lip, recess = 0.035, 0.045
    profile = [(0.0, recess), (r_end - lip, recess), (r_end - lip, 0.0)]
    n_wall = 10
    for i in range(n_wall + 1):
        z = H * i / n_wall
        profile.append((radius(z), z))
    profile += [(r_end - lip, H), (r_end - lip, H - recess), (0.0, H - recess)]

    # Face band i joins profile points i and i+1; the outer wall bands are 3..3+n_wall-1
    # (0: bottom lid, 1: bottom inner lip, 2: bottom rim annulus).
    wall_first = 3
    wall_last = 3 + n_wall

    def face_mat(s, ring):
        if wall_first <= ring < wall_last:
            return 0 if s % 2 == 0 else 1
        return 2

    body = add_lathe("barrel_body", profile, seg, face_mat, mats=(stave_a, stave_b, lid))
    parts = [body]

    # Iron bands: short thick tubes hugging the bulge.
    band_h = 0.06
    for zc in (0.11, 0.38, H - 0.38, H - 0.11):
        r_out = max(radius(zc - band_h / 2), radius(zc + band_h / 2), radius(zc)) + 0.012
        r_in = r_out - 0.03
        prof = [(r_in, zc - band_h / 2), (r_out, zc - band_h / 2), (r_out, zc + band_h / 2),
                (r_in, zc + band_h / 2), (r_in, zc - band_h / 2)]
        band = add_lathe("band", prof[:-1], seg, mats=(iron,))
        # close the tube (last ring back to first) by bridging manually
        bm = bmesh.new()
        bm.from_mesh(band.data)
        bm.verts.ensure_lookup_table()
        n = seg
        top_inner = bm.verts[3 * n:4 * n]
        bot_inner = bm.verts[0:n]
        for s in range(n):
            s2 = (s + 1) % n
            bm.faces.new((top_inner[s], top_inner[s2], bot_inner[s2], bot_inner[s]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(band.data)
        bm.free()
        parts.append(band)

    obj = join(parts, "Barrel")
    ground_and_center(obj)
    smooth_by_angle(obj, 35)
    return obj


def build_mushroom():
    """~1.2 m toadstool: beige stem, red dome cap with white spots, cream gills."""
    stem_mat = make_material("Mushroom_Stem", (0.80, 0.68, 0.48), roughness=0.8)
    gill_mat = make_material("Mushroom_Gills", (0.88, 0.78, 0.62), roughness=0.9)
    cap_mat = make_material("Mushroom_Cap", (0.70, 0.035, 0.025), roughness=0.45)
    spot_mat = make_material("Mushroom_Spots", (0.92, 0.92, 0.88), roughness=0.6)

    seg = 20
    # Stem: flared base, slight taper, a little skirt ring near the top.
    stem_prof = [(0.0, 0.0), (0.20, 0.0), (0.21, 0.05), (0.17, 0.14), (0.145, 0.32),
                 (0.13, 0.55), (0.125, 0.66), (0.19, 0.64), (0.20, 0.68), (0.125, 0.72),
                 (0.12, 0.82), (0.0, 0.82)]
    stem = add_lathe("stem", stem_prof, seg, mats=(stem_mat,))

    # Cap: ellipsoidal dome (R x Hc) sitting at z0, with an underside rolling in.
    R, Hc, z0 = 0.55, 0.42, 0.78
    cap_prof = [(0.0, z0 + Hc)]
    n = 8
    t_max = math.radians(100)
    for i in range(1, n + 1):
        t = t_max * i / n
        cap_prof.append((R * math.sin(t), z0 + Hc * math.cos(t)))
    rim_r, rim_z = cap_prof[-1]
    cap_prof += [(rim_r - 0.06, rim_z - 0.015), (0.30, z0 - 0.02), (0.13, z0 + 0.02), (0.0, z0 + 0.03)]
    under_first = n  # ring index where underside starts

    def cap_face_mat(s, ring):
        return 1 if ring >= under_first else 0

    cap = add_lathe("cap", cap_prof, seg, cap_face_mat, mats=(cap_mat, gill_mat))

    parts = [stem, cap]

    # White spots: flattened spheres aligned to the dome normal.
    spots = [  # (polar angle deg from top, azimuth deg, radius)
        (0, 0, 0.085), (32, 20, 0.07), (34, 140, 0.075), (30, 260, 0.065),
        (58, 75, 0.08), (60, 195, 0.07), (57, 315, 0.075), (80, 10, 0.06),
        (82, 130, 0.065), (78, 245, 0.06), (45, 330, 0.05), (70, 105, 0.045),
    ]
    for i, (pol, az, sr) in enumerate(spots):
        t, a = math.radians(pol), math.radians(az)
        p = Vector((R * math.sin(t) * math.cos(a), R * math.sin(t) * math.sin(a), z0 + Hc * math.cos(t)))
        # Gradient of x^2/R^2 + y^2/R^2 + (z-z0)^2/Hc^2.
        nrm = Vector((p.x / R ** 2, p.y / R ** 2, (p.z - z0) / Hc ** 2)).normalized()
        spot = add_uv_sphere(f"spot{i}", sr, segments=10, rings=5, mat=spot_mat)
        rot = nrm.to_track_quat("Z", "Y").to_matrix().to_4x4()
        spot.matrix_world = Matrix.Translation(p + nrm * 0.002) @ rot @ Matrix.Diagonal((1, 1, 0.3, 1))
        parts.append(spot)

    obj = join(parts, "Mushroom")
    ground_and_center(obj)
    smooth_by_angle(obj, 50)
    return obj


# --------------------------------------------------------------------------
# Optional preview render (scratch only)
# --------------------------------------------------------------------------

def render_preview(obj, path):
    scene = bpy.context.scene
    dims = obj.dimensions
    size = max(dims.x, dims.y, dims.z)
    target = Vector((0, 0, dims.z * 0.45))

    # Ground plane
    mesh = bpy.data.meshes.new("preview_ground")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=size * 4)
    bm.to_mesh(mesh)
    bm.free()
    ground = new_object("preview_ground", mesh)
    set_material(ground, make_material("preview_ground_mat", (0.35, 0.37, 0.4), roughness=0.9))

    cam_data = bpy.data.cameras.new("preview_cam")
    cam_data.lens = 50
    cam = new_object("preview_cam", cam_data)
    direction = Vector((1.0, -1.25, 0.8)).normalized()
    cam.location = target + direction * size * 2.7
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    sun_data = bpy.data.lights.new("preview_sun", "SUN")
    sun_data.energy = 3.5
    sun_data.angle = math.radians(8)
    sun = new_object("preview_sun", sun_data)
    sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(35))

    world = bpy.data.worlds.new("preview_world")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = next((nd for nd in world.node_tree.nodes if nd.type == "BACKGROUND"), None)
    if bg is not None:
        bg.inputs["Color"].default_value = (0.55, 0.6, 0.68, 1.0)
        bg.inputs["Strength"].default_value = 0.9
    else:
        world.color = (0.55, 0.6, 0.68)

    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 48
        scene.cycles.use_denoising = True
    except Exception as exc:  # pragma: no cover
        print("[models] Cycles unavailable, using EEVEE:", exc)
        scene.render.engine = "BLENDER_EEVEE"
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print(f"[models] preview {path}")


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------

MODELS = [
    ("crate", build_crate, os.path.join(OUT_DIR, "props", "crate.glb")),
    ("barrel", build_barrel, os.path.join(OUT_DIR, "props", "barrel.glb")),
    ("mushroom", build_mushroom, os.path.join(OUT_DIR, "nature", "mushroom.glb")),
]


def main():
    for name, builder, path in MODELS:
        reset_scene()
        obj = builder()
        dims = obj.dimensions
        print(f"[models] {name}: dims {dims.x:.3f} x {dims.y:.3f} x {dims.z:.3f} m, "
              f"{len(obj.data.polygons)} faces, {len(obj.data.materials)} materials")
        export_glb(obj, path)
        if PREVIEW_DIR:
            os.makedirs(PREVIEW_DIR, exist_ok=True)
            render_preview(obj, os.path.join(PREVIEW_DIR, f"{name}.png"))


if __name__ == "__main__":
    main()
