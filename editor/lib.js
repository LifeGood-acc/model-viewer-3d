// Pure helpers: strings, number formats, 3MF inspection. No DOM, no three.js, so `orca plugin test` can run them in Node.
import { unzipSync } from './vendor/addons/libs/fflate.module.js'
import { hasExternalModels, LIMITS } from './threemf.js'
import { EXPORT_STRINGS } from './shared/export-strings.js'
import { TOOLS_STRINGS } from './shared/tools-strings.js'
import { SESSION_STRINGS } from './shared/session-strings.js'
import { STUDIO_STRINGS } from './shared/studio-strings.js'
import { PARTINFO_STRINGS } from './shared/partinfo-strings.js'
import { MEASURE_STRINGS } from './shared/measure-strings.js'
import { CHROME_STRINGS } from './shared/chrome-strings.js'
import { sniffText } from './formats.js'

// ---------- strings ----------
export const STRINGS = {
  en: {
    background: 'Background',
    bg_auto: 'like Orca',
    bg_light: 'light',
    bg_dark: 'dark',
    bg_look: 'like the look',
    surface: 'Surface',
    mesh: 'Mesh',
    tip_mesh_on: 'Surface shown. Click for the mesh (W)',
    tip_surface_on: 'Show the surface again (W)',
    tip_texture_shading: 'Textures show in the Original and Flat looks only',
    reset_prefs: 'Reset all',
    texture: 'Texture',
    grid: 'Grid',
    axes: 'Axes',
    box: 'Box',
    over: 'Mesh over',
    backfaces: 'Backfaces',
    panel: 'Sidebar',
    tip_background: 'Next background (B)',
    tip_texture: 'Textures on or off (T)',
    tip_grid: 'Floor grid (G)',
    tip_axes: 'X (red), Y (green), Z (blue) axes at the origin',
    tip_box: 'Bounding box',
    tip_over: 'Draws the mesh lines over the closed surface',
    tip_backfaces: 'Draw the back side of surfaces',
    tip_panel: 'Show or hide the sidebar (P)',
    stats: 'Details',
    orientation: 'Orientation',
    up_is: 'Up is',
    up_y: '+Y up (default, glTF)',
    up_negy: '−Y up (OpenCV / COLMAP)',
    up_z: '+Z up (CAD, 3D printing)',
    hint_y: '+Y is up. glTF files are always +Y up (meters); other formats store no up axis, so choose the one that fits.',
    hint_negy: 'Data with y pointing down (OpenCV, COLMAP) is turned 180° about the X axis.',
    hint_z: 'Z-up data (CAD, 3D printing, Blender) is turned −90° about the X axis.',
    points: 'Points',
    point_size: 'Point size',
    ply_confirm_unit: 'PLY has no unit. The raw extents are {size}. Check them against a known measurement, choose the unit and press “Set as”. The coordinates stay the same.',
    unit_assigned: 'assigned by you',
    cmp_raw_size: '{size} (raw, unit unconfirmed)',
    dev_title: 'Deviation map',
    dev_b_unit: 'B unit to confirm',
    dev_choose_unit: 'Choose…',
    dev_b_up: 'B up axis for measurement',
    dev_align: 'Alignment for measurement',
    dev_tolerance: 'Tolerance (mm)',
    dev_threshold: 'Tolerance: {tol} mm',
    dev_run: 'Confirm and measure',
    dev_clear: 'Hide map',
    dev_scope: 'The views keep their original coordinates. The map converts the confirmed units to mm for measurement in both directions. All parts are included, even hidden ones. Mesh samples are vertices and face centers measured to the nearest triangle; points use the nearest point. Sampling can miss differences and point spacing affects the result. Distances ≤ {tol} mm count as zero. Floor and middle translates B and can hide a positional offset. No automatic registration. Files stay unchanged.',
    dev_side: '{side}: {size} {unit}, up {up}',
    dev_side_unknown: '{side}: raw extents {size}, unit unconfirmed',
    dev_unit: 'Confirm the unit for A in Info and choose the unit for B here if it does not have one. Check the raw extents against a known measurement.',
    dev_busy: 'Measuring…',
    dev_cancelled: 'Measurement cancelled.',
    dev_kind: 'Use two static meshes or two point clouds. Mixed geometry, paths, splats, instanced and animated geometry are unsupported.',
    dev_degenerate: 'A mesh has a triangle with no area. Use meshes with valid triangles.',
    dev_coords: 'The geometry has invalid coordinates or exceeds the supported coordinate range.',
    dev_limit: 'Each file can have at most {verts} vertices and {faces} triangles. Reduce the size before comparing.',
    dev_budget: 'This geometry took too many distance queries. Try a simpler model.',
    dev_timeout: 'The deviation map reached its time limit. No result is available.',
    dev_exploded: 'Return the exploded model to its assembled position first.',
    dev_failed: 'The distance calculation did not finish.',
    dev_stats: '{dir} · {n} samples · RMS {rms} mm · max {max} mm · {over} above tolerance',
    print_title: '3D print inspection',
    print_mode: 'Check',
    print_walls: 'Wall thickness',
    print_geometry: 'Print geometry',
    print_threshold: 'Minimum thickness (mm)',
    print_direction: 'Build direction',
    print_model_up: 'Model up axis',
    print_angle: 'Overhang angle from vertical (°)',
    print_run: 'Inspect',
    print_wall_method: 'Pink marks show thin samples. Each triangle center is sampled along its inward normal within its own mesh. All parts are included. Inward-facing shells, including possible cavities, require further inspection. Small features between samples can be missed.',
    print_geometry_method: 'Counts include hidden parts. Yellow shows downward overhangs above the lowest plane. Orange and purple show open and non-manifold edges. Green shows vertices with separate face fans. Blue shows collapsed faces. Inward-facing shells may be cavities. Intersections, support paths and printer settings need separate checks.',
    print_finding: 'Type of marking',
    print_finding_number: 'Finding number',
    print_thin: 'Thin samples',
    print_overhang: 'Overhangs',
    print_open: 'Open edges',
    print_nonmanifold: 'Non-manifold edges',
    print_pinch: 'Vertices with separate face fans',
    print_degenerate: 'Collapsed faces',
    print_value: 'Sample value {value} {unit}',
    print_running: 'Inspecting…',
    print_changed: 'The model changed. Run the check again.',
    print_assembled: 'Stop the animation and return the model to its assembled position first.',
    print_units: 'Confirm the model unit in Info or Edit before measuring thickness.',
    print_kind: 'Use a static triangle mesh. Point clouds, paths, mixed geometry, instances and animated models are unsupported.',
    print_coords: 'The model contains invalid coordinates or exceeds the supported coordinate range.',
    print_limit: 'The model exceeds the inspection size limit of 25,000 vertices or 25,000 triangles.',
    print_budget: 'The inspection reached its time or query limit. No result is available.',
    print_error: 'The inspection did not finish. No result is available.',
    print_coverage: '{checked} faces evaluated, {unresolved} unresolved.',
    print_partial: 'Partial result. The unresolved areas need further inspection.',
    print_display_limit: 'Only locatable findings are marked, up to 1,000 per type.',
    print_wall_result: '{thin} samples below minimum thickness.',
    print_geometry_result: '{overhang} overhang faces, {open} open edges, {nonmanifold} non-manifold edges, {pinch} vertices with separate face fans, {flipped} edges with inconsistent winding, {degenerate} collapsed faces, {inverted} inward-facing shells.',
    dev_offset: 'B shift in the aligned axes (X, Y, Z): {offset} mm.',
    parts: 'Parts',
    parts_visible: '{v} / {n} visible',
    all: 'All',
    none: 'None',
    invert: 'Invert',
    color_by_part: 'Color by part',
    tip_color_by_part: 'Give every part its own color',
    tip_tint_shading: 'Colors per part show in the Original look only',
    studio_unlit: 'This look is not lit: studio lights change nothing here',
    studio_points_no_shadow: 'Points and splats cast no shadow',
    tip_needs_selection: 'Select a part first',
    layer_upto: 'Up to layer {n} / {total}',
    layer_travel: 'Show travel moves',
    parts_hint: 'Click a part in the view to select it. Double-click a row to show only that part.',
    parts_more: '… and {n} more (list limited to {max}; the buttons beside the list apply to all parts).',
    visible_label: 'Visible: {name}',
    s_size: 'File size',
    s_triangles: 'Triangles',
    s_vertices: 'Vertices',
    s_points: 'Points',
    s_parts: 'Parts',
    s_objects: 'Objects',
    s_extent: 'Size X × Y × Z',
    s_height: 'Height range',
    s_grid: 'Grid step',
    s_texture: 'Texture',
    s_texture_n: '{n} images',
    s_unit: 'Unit',
    s_load: 'Load time',
    unit_gltf: 'meters (glTF)',
    unit_stl: 'unknown (usually mm)',
    unit_unknown: 'not stored (meters assumed)',
    unit_short_stl: 'units',
    unit_gcode: 'millimeters (G-code)',
    unit_fbx_file: '{unit} (from the FBX file)',
    unit_fbx_guess: 'centimeters (FBX default; the file does not say)',
    u_micron: 'micrometers (from file)',
    u_millimeter: 'millimeters (from file)',
    u_centimeter: 'centimeters (from file)',
    u_inch: 'inches (from file)',
    u_foot: 'feet (from file)',
    u_meter: 'meters (from file)',
    part_mesh: 'Part',
    part_points: 'Points',
    part_lines: 'Lines',
    preset: 'View',
    pv_all: 'Show all (R)',
    pv_hero: 'Hero',
    pv_iso: 'Isometric',
    pv_front: 'Front',
    pv_back: 'Back',
    pv_left: 'Left',
    pv_right: 'Right',
    pv_top: 'Top',
    pv_bottom: 'Bottom',
    tip_preset: 'Pick a view (keys 1 to 8, R shows all)',
    measure: 'Measure',
    tip_measure: 'Measure the distance between two points on the surface (M)',
    compare: 'Compare',
    tip_compare: 'Compare A with a second file B side by side',
    cmp_canvas_label: 'Second 3D view (B) of the comparison',
    cmp_link: 'Link cameras',
    cmp_physical: 'Match physical scale',
    cmp_physical_active: 'Shared scale in {unit}.',
    cmp_physical_unconfirmed: 'Choose a unit for each model with unconfirmed dimensions.',
    cmp_unit_a: 'Unit for A',
    cmp_unit_b: 'Unit for B',
    cmp_unit_unconfirmed: 'Unconfirmed',
    load_budget_title: 'Open this model?',
    load_budget_combined: 'Including {resident} models or decoders already in memory: {bytes} of input, about {geo} of glTF geometry and {tex} for {n} textures, with {tris} triangles and {points} points.',
    load_replace_budget: 'This file ({size}) and the files already in memory ({resident}) exceed the {max} limit.',
    keep_gltf_neighbors: 'To reopen this glTF, drop it together with its companion files again.',
    bom_csv_scope: 'Parts for CSV export',
    bom_csv_all: 'All parts',
    bom_csv_visible: 'Visible parts',
    bom_csv_save: 'Save parts list (CSV)…',
    bom_csv_note: 'Visible parts respects hidden, isolated and size-filtered parts. Table search affects the table only.',
    bom_csv_length: 'Length',
    bom_csv_width: 'Width',
    bom_csv_height: 'Height',
    bom_csv_assumed: '{unit} (assumed)',
    bom_csv_failed: 'The parts list could not be saved.',
    bom_csv_prepare: 'Prepare CSV',
    bom_csv_working: 'Preparing the parts list…',
    bom_csv_ready: 'The parts list is ready to save.',
    bom_csv_saved: 'Parts list saved.',
    bom_csv_save_retry: 'Saving failed. The parts list is still ready to save.',
    bom_csv_limit: 'This parts list exceeds the export limit. Select visible parts to export a smaller list.',
    bom_size_export: 'They stay in the parts table and 3D exports. A CSV of visible parts omits them.',
    export_worker_failed: 'The export could not run in the background.',
    export_geometry_limit: 'The geometry exceeds the memory limit for this export.',
    export_name_limit: 'A part name exceeds the export limit.',
    edge_check: 'Locate mesh defects',
    edge_clear: 'Clear defects',
    edge_group: 'Part and defect type',
    edge_number: 'Edge number',
    edge_jump: 'Go to edge',
    edge_open: 'Open edges',
    edge_nonmanifold: 'Non-manifold edges',
    edge_pause_animation: 'Pause the animation to check its current pose.',
    edge_clipped: 'This edge is outside the visible section.',
    edge_no_mesh: 'There are no visible static meshes to check.',
    edge_running: 'Checking visible meshes…',
    edge_counts: 'Source meshes contain {open} open and {nonmanifold} non-manifold edges.',
    edge_shown: '{n} edge locations marked.',
    edge_colors: 'Open edges are orange. Non-manifold edges are violet.',
    edge_skipped: '{n} visible parts were skipped because they are points, lines or deforming meshes.',
    edge_incomplete: 'The check or the displayed edge locations are incomplete.',
    edge_error: 'Could not locate mesh defects. {why}',
    cmp_choose_b: 'Choose B…',
    cmp_replace_b: 'Replace B…',
    cmp_close_b: 'Close B',
    cmp_a_empty: 'A: no file',
    cmp_b_empty: 'B: choose a second file, or drop it on this half',
    cmp_unnamed: '(no name)',
    cmp_head: '{side} · {name} · {type} · {size}',
    cmp_zoom_tip: 'Zoom since last fit. Click or press R to fit the view.',
    cmp_units_differ: 'The units differ: A is in {a}, B is in {b}. Both are drawn as stored, nothing is scaled, so the sizes are not comparable as they stand.',
    cmp_nums_title: 'Numbers: A and B',
    cmp_nums_cols: 'A|B|B minus A',
    cmp_n_tris: 'Triangles',
    cmp_n_parts: 'Parts',
    cmp_n_size_x: 'Size X',
    cmp_n_size_y: 'Size Y',
    cmp_n_size_z: 'Size Z',
    cmp_n_volume: 'Volume',
    cmp_nums_nolen: 'Comparing dimensions and volume requires the same confirmed unit for both models.',
    cmp_nums_foot: 'Differences are B minus A. A uses the current working copy and B uses the loaded geometry. Volume is available for closed meshes up to 500,000 triangles.',
    cmp_units_assumed: 'At least one unit is unconfirmed. Its header shows raw dimensions. Confirm the units to compare sizes or measure distances.',
    cmp_usdz: 'A USDZ file cannot be shown here, so it cannot be the second file either.',
    cmp_busy: 'Another file is being opened. Try again when it is done.',
    cmp_volume_failed: 'The volume of model B could not be calculated.',
    load_wait_decode: 'Waiting for the previous decoder to release its memory…',
    load_scene_limit: 'This glTF scene has too many objects, nested groups or instance placements to open safely.',
    load_geometry_limit: 'The estimated decoded glTF geometry in memory ({geo}) exceeds the {max} limit.',
    load_worker_failed: 'The glTF preparation could not run in the background.',
    cmp_too_big_sum: 'A ({a}) and B ({b}) together are more than the {max} that fit in memory. Close A or choose a smaller file.',
    cmp_gate_title: 'Open the second file?',
    cmp_b_look: 'B shading',
    cmp_b_opacity: 'B opacity',
    cmp_overlay: 'Overlay',
    cmp_overlay_tip: 'B inside A in one view: A grey, B orange',
    cmp_align_origin: 'Same origin',
    cmp_align_floor: 'Floor and middle',
    cmp_align_tip: 'Where B stands: same origin, or same floor and middle',
    cmp_sticks_b: 'Show what B adds',
    cmp_sticks_a: 'Show what A has beyond B',
    cmp_legend_b: 'Grey: A, or equal to B. Orange: B beyond A.',
    cmp_legend_a: 'Orange: B, or equal to A. Grey: A beyond B.',
    cmp_replace_budget: 'There is not enough room to retain both B models during replacement. Close B first to load this file.',
    cmp_overlay_note: 'The overlay is only meaningful when both files share one origin and one unit (typical for two revisions of one CAD file; not for scans). Nothing is scaled or aligned automatically. Surfaces that lie exactly on each other count as equal; parts of B inside A stay hidden.',
    cmp_section_note: 'The section cuts A and B at the same place in the world; its range covers both.',
    cmp_gate_text: 'A and B together are {size}. Both are decoded in memory and may need several times that. Load B anyway?',
    measure_hint: 'Click two points on the surface. Click again to start over, Esc to leave.',
    measure_no_surface: 'This file has no triangle surface to measure on (point clouds and lines cannot be measured).',
    m_distance: 'Distance',
    m_delta: 'Along X, Y, Z',
    save_image: 'Save image',
    tip_save_image: 'Save the current view as a PNG file',
    save_failed: 'The image could not be saved here.',
    section_title: 'Section',
    sec_off: 'Off',
    sec_axis: 'Cut along',
    sec_pos: 'Position',
    sec_flip: 'Flip side',
    shading_title: 'Appearance',
    shading: 'Shading',
    sh_original: 'Original',
    sh_solid: 'Solid gray',
    sh_normals: 'Normals',
    sh_xray: 'X-ray',
    sh_matcap: 'Matcap',
    sh_flat: 'Flat',
    sh_vertex: 'Vertex colors',
    opacity: 'Opacity',
    texsize: 'Texture size',
    ts_full: 'Full',
    ts_4096: 'Max 4096 px',
    ts_2048: 'Max 2048 px',
    ts_1024: 'Max 1024 px',
    s_texmem: 'Texture memory',
    filter: 'Filter parts',
    filter_ph: 'Filter by name',
    filter_none: 'No part matches.',
    anim_play: 'Play',
    anim_pause: 'Pause',
    anim_clip: 'Animation',
    anim_title: 'Animation',
    drop_title: 'Drop a 3D file here',
    drop_title_replace: 'Drop to open this file',
    drop_formats: 'Supported: {list}',
    drop_hint: 'You can drag a file in from Finder or any folder, one after another: each one replaces the view.',
    pick_file: 'Choose file…',
    pick_folder: 'Choose folder…',
    reading_folder: 'Reading the folder …',
    tip_pick_folder: 'Open the first model in a folder.',
    open_file: 'Open another file…',
    tip_open_file: 'Open a file from anywhere (or drop it onto the view)',
    unsupported_file: 'The format .{ext} is not supported here. Supported: {list}.',
    unsupported_step: 'STEP files (.{ext}) open in the companion plugin STEP Viewer 3D. Install it and open the file from the file tree, or drop it there.',
    drop_more: '{n} more file(s) were ignored: drop files one at a time.',
    drop_nothing: 'Nothing to open: the drop contained no files.',
    too_big: 'This file is {size}. Files above {max} cannot be read here (browser memory limit).',
    read_failed: 'The file could not be read: {why}',
    big_gate: 'This file is {size}. Loading it may take a while and use several GB of memory.',
    load_anyway: 'Load anyway',
    budget_gate: 'Opening {bytes} of input may need {geo} for glTF geometry and {tex} for {n} textures, with {tris} triangles and {points} points.',
    budget_note: 'Estimated glTF load: {geo} of geometry and {tex} for {n} textures, with {tris} triangles and {points} points.',
    cancel: 'Cancel',
    s_name: 'File',
    start_title: 'Open a 3D file',
    toolbar_label: 'Toolbar',
    side_title: 'Sidebar',
    side_close: 'Close sidebar',
    side_empty: 'Open a file to see its details and settings here.',
    more: 'More ▾',
    more_tip: 'More: open a folder, reset everything',
    resizer_label: 'Resize the sidebar (arrow keys; double-click resets)',
    waiting: 'Waiting for the file …',
    gl_lost: 'The graphics context was lost (for example after a GPU reset). The view returns when the system restores it.',
    gl_unavailable: 'WebGL is not available here, so 3D models cannot be drawn.',
    canvas_label: '3D view. Arrow keys move the view, plus and minus zoom, R resets.',
    loading: 'Loading {type} ({size}) …',
    loading_pct: 'Reading {type} ({size}) … {pct} %',
    empty: 'The file is empty (0 bytes). It may still be written, or the writer stopped early.',
    glb_draco: 'The Draco decoder could not run here: {why}',
    ktx2_blocked: '{n} KTX2 texture(s) cannot be decoded in this frame (the Basis decoder needs dynamic code, which Orca does not allow in plugin frames); the model is shown without them. A .glb with PNG or JPEG textures shows them.',
    fbx_unit_odd: 'The file names a unit scale of {v} (centimeters per unit), which is none of the usual units; the numbers are shown as centimeters.',
    gcode_part_extrusion: 'Extrusion moves',
    gcode_part_travel: 'Travel moves',
    gcode_reading: 'Reading the G-code … {pct} %',
    gcode_info: 'Toolpath: {layers} layer(s), {ext} extrusion segments, {trv} travel segments (a hidden part), {fil} of filament counted on the E axis. Not read: tool changes, firmware retraction, temperatures.',
    gcode_truncated: 'The file has more moves than the {n} this viewer draws; only the first {n} segments are shown (the end of the print is missing).',
    gcode_arcs: '{n} arc(s) in a plane other than XY were drawn as straight lines.',
    gcode_none: 'No moves were found in this G-code.',
    xyz_none: 'No points were found in this file (expected lines of x y z or x y z r g b).',
    obj_bad_faces: '{n} triangle(s) were left out: their faces name vertices that are not in the file.',
    why_memory: 'There is not enough memory to read this file here.',
    why_damaged: 'The file is damaged (its structure does not match what it says about itself).',
    binary_as_text: 'This looks like a binary file that Orca handed over as text, so it cannot be read faithfully. Drop the file onto the view (or use Open another file…) instead.',
    unexpected_error: 'Something went wrong: {why}',
    ply_ambiguous: 'The PLY header defines the same field more than once or names conflicting fields.',
    ply_bad_face: 'A PLY face references a missing or invalid vertex.',
    ply_short: 'The PLY header promises {declared} data lines but the file has {actual}: it is cut off or its counts are wrong, so what is shown may be incomplete or wrong.',
    xyz_comma: '{n} line(s) had a decimal comma and were read as such.',
    gltf_bad_json: 'This .gltf file is not valid JSON.',
    gltf_missing_files: 'This .gltf refers to {n} separate file(s) that were not dropped with it: {list}. Drop the .gltf together with those files (or with their folder) onto the view, or use a .glb.',
    gltf_missing_images: '{n} picture file(s) were not found ({list}); the surfaces that use them show without a texture.',
    folder_truncated: 'The folder has more than {n} files; only the first {n} (the top of the folder first) were read.',
    gltf_short_buffer: 'The file {name} is shorter than the .gltf says: it is incomplete.',
    fmt_fbx: 'FBX: scenes from Blender, Maya and game engines (meshes, materials, embedded textures, animation); the unit and up axis are read from the file.',
    fmt_pcd: 'PCD, XYZ: point clouds (Point Cloud Library and plain text), with colors when the file has them.',
    fmt_blend: 'Blender (.blend): meshes, parts, colors and metal/roughness of the material are shown; it is read only, so changes go into an exported copy (GLB, OBJ, STL), never back into the .blend.',
    blend_not_blend: 'This is not a Blender file (it does not start with "BLENDER" and is not compressed with zstd or gzip).',
    blend_old: 'This Blender file is from version {version}; versions before 2.80 are not supported. Open it in Blender 2.80 or newer and save it again.',
    blend_new_format: 'This Blender file uses the file format of Blender 5.0 or newer ({header}), which this viewer cannot read yet. Save it from Blender 4.x ("Save As"), or export a GLB from Blender.',
    blend_truncated: 'The Blender file is cut off (it ends before it should); it may not have been copied or downloaded completely.',
    blend_corrupt: 'The Blender file is damaged or uses a layout this viewer does not know ({stage}).',
    blend_too_large: 'The Blender file is too large to open safely here (more than about 600 MB unpacked, or too many parts or triangles).',
    blend_zstd_bad: 'The compressed data of the Blender file is damaged (zstd).',
    blend_dictionary: 'The Blender file uses a zstd dictionary, which is not supported.',
    blend_no_mesh: 'The Blender file has no mesh objects to show (only cameras, lights, or objects that are not meshes).',
    blend_readonly: 'Blender file: shown read only. This viewer cannot save changes back into a .blend; use the export to get a copy (GLB, OBJ or STL).',
    blend_modifiers: '{n} object(s) have modifiers (bevel, subdivision, mirror...). They are not applied, so these objects show the mesh before the modifiers.',
    blend_ignored: 'Not shown: {cameras} camera(s), {lights} light(s), {other} other object(s) (curves, text, armatures...), animation and textures.',
    blend_textured: '{n} material(s) take their color from an image or a node; the plain base color is used instead.',
    blend_instances: '{n} object(s) are collection instances; their contents are not shown.',
    blend_no_material: '{n} part(s) have no material and are shown in gray.',
    blend_backdrop: '{n} very large helper surface(s) ({names}) are hidden at the start and left out of the framing; switch them on in the part tree.',
    fmt_gcode: 'G-code: the toolpath of a print, colored by height, arcs included; travel moves are a hidden part; the Layers tab has a slider up to a layer.',
    fmt_gltf: 'GLTF: the text form of glTF; its separate files (.bin, pictures) are read when dropped together with it, or from a dropped folder.',
    explode: 'Explode',
    part_opacity: 'Selected part',
    tip_fit: 'Zoom to the selected part, or show everything (F)',
    drop_examples: 'Or try an example:',
    ex_table: 'Table scene',
    ex_torus: 'Torus',
    ex_cloud: 'Point cloud',
    fmt_glb: 'GLB / glTF: scenes with parts, materials, textures and animations; the best format for viewing.',
    fmt_ply: 'PLY: meshes and point clouds from scanners and photogrammetry (Gaussian-splat files also show as splats).',
    fmt_splat: 'SPLAT, SPZ: Gaussian-splat scenes (shown as splats; Appearance > Show as switches to points).',
    fmt_stl: 'STL: plain triangles from CAD and 3D printing, without colors.',
    fmt_obj: 'OBJ: meshes with named groups; colors only through a separate material file.',
    fmt_3mf: '3MF: 3D printing with colors and units; slicer projects (Bambu Studio, Orca Slicer) open too.',
    splat_mode: 'Show as',
    sm_splat: 'Splats',
    sm_points: 'Colored points',
    splat_failed: 'The splat renderer could not start here ({why}); the file is shown as colored points.',
    splat_dropped: 'A tool changed the points, so the splats are off; open the file again to see them.',
    cannot_read: 'This {type} file ({size}) cannot be read. It is probably incomplete (still being written) or damaged.',
    no_geometry: 'The file contains no geometry (no triangles, points or lines).',
    bad_coords: 'The file contains no valid coordinates (empty or not finite). It may be truncated or damaged.',
    no_triangles: 'The STL file contains no triangles.',
    usdz_usdc: 'USDZ ({size}) holds its scene as binary USD (.usdc). The library available for plugins (three.js) has no reader for that: its USD loader reads text USD only, and for .usdc it returns an empty scene, so the file is not opened rather than shown empty. Select the file in Finder and press Space (Apple AR Quick Look), or export the scene as .glb.',
    usdz: 'USDZ ({size}) cannot be shown here. It is built for Apple AR Quick Look: select the file in Finder and press Space. A .glb of the same scene is usually the better file to open here.',
    as_text: 'The file arrived as text; the viewer needs the raw bytes.',
    unsupported: 'The format .{type} is not supported.',
    warn_big_mesh: 'Large mesh ({n} triangles): orbiting may stutter. Keep the mesh off.',
    warn_many_points: 'Many points ({n}): orbiting may stutter. A smaller point size helps.',
    threemf_no_model: '3MF: no 3D model (3D/3dmodel.model) in the archive.',
    threemf_main_elsewhere: '3MF: main model is not where expected ({name}).',
    ext_slice: 'Slice extension: slices are not drawn.',
    ext_beam: 'Beam lattice: lattice struts are not drawn.',
    ext_beam_balls: 'Beam lattice (balls): not drawn.',
    ext_slicer: 'Slicer metadata (names, settings, extruders) is not used.',
    ext_unknown: 'Extension not drawn: {uri}',
    threemf_paint: 'Painted colors (multi-color print): {n} triangles are shown in the filament color they are painted with; {k} are painted finer than this viewer shows and keep the part\'s color.',
    ext_missing: '{n} part file(s) or object(s) that the model refers to are missing from the package: those parts are not shown.',
    threemf_too_large: '3MF: the package is too large to open safely (more than about 0.9 GB unpacked, or too many parts).',
    threemf_cyclic: '3MF: the objects refer to each other in a loop or nest too deeply.',
    ext_required: 'Extensions the file requires: {list}'
  },
  de: {
    background: 'Hintergrund',
    bg_auto: 'wie Orca',
    bg_light: 'hell',
    bg_dark: 'dunkel',
    bg_look: 'wie der Look',
    surface: 'Fläche',
    mesh: 'Mesh',
    tip_mesh_on: 'Fläche wird gezeigt. Klick: Mesh (W)',
    tip_surface_on: 'Wieder die Fläche zeigen (W)',
    tip_texture_shading: 'Texturen gibt es nur in den Looks Original und Flach',
    reset_prefs: 'Alles zurücksetzen',
    texture: 'Textur',
    grid: 'Raster',
    axes: 'Achsen',
    box: 'Box',
    over: 'Netz drüber',
    backfaces: 'Rückseiten',
    panel: 'Seitenleiste',
    tip_background: 'Nächster Hintergrund (B)',
    tip_texture: 'Textur an oder aus (T)',
    tip_grid: 'Bodenraster (G)',
    tip_axes: 'Achsen X (rot), Y (grün), Z (blau) am Ursprung',
    tip_box: 'Umgebungsbox',
    tip_over: 'Zeichnet die Netzlinien über die geschlossene Fläche',
    tip_backfaces: 'Rückseiten der Flächen zeichnen',
    tip_panel: 'Seitenleiste ein- oder ausblenden (P)',
    stats: 'Kennzahlen',
    orientation: 'Ausrichtung',
    up_is: 'Oben ist',
    up_y: '+Y oben (Standard, glTF)',
    up_negy: '−Y oben (OpenCV / COLMAP)',
    up_z: '+Z oben (CAD, 3D-Druck)',
    hint_y: '+Y ist oben. glTF-Dateien sind immer +Y oben (Meter); andere Formate speichern keine Oben-Achse, dann die passende wählen.',
    hint_negy: 'Daten mit nach unten zeigender y-Achse (OpenCV, COLMAP) werden um 180° um die X-Achse gedreht.',
    hint_z: 'Z-oben-Daten (CAD, 3D-Druck, Blender) werden um −90° um die X-Achse gedreht.',
    points: 'Punkte',
    point_size: 'Punktgröße',
    ply_confirm_unit: 'PLY speichert keine Einheit. Die Rohmaße sind {size}. Vergleiche sie mit einem bekannten Maß, wähle die Einheit und klicke auf „Festlegen“. Die Koordinaten bleiben gleich.',
    unit_assigned: 'selbst festgelegt',
    cmp_raw_size: '{size} (Rohmaße, Einheit unbestätigt)',
    dev_title: 'Abweichungskarte',
    dev_b_unit: 'Einheit von B bestätigen',
    dev_choose_unit: 'Auswählen…',
    dev_b_up: 'Aufwärtsachse von B für die Messung',
    dev_align: 'Ausrichtung für die Messung',
    dev_tolerance: 'Toleranz (mm)',
    dev_threshold: 'Toleranz: {tol} mm',
    dev_run: 'Bestätigen und messen',
    dev_clear: 'Karte ausblenden',
    dev_scope: 'Die Ansichten behalten ihre ursprünglichen Koordinaten. Die Karte rechnet die bestätigten Einheiten für die Messung in beide Richtungen in mm um. Sie erfasst auch ausgeblendete Teile. Netzpunkte an Ecken und Flächenmitten werden zum nächsten Dreieck gemessen, Punktwolken zum nächsten Punkt. Die Stichprobe kann Unterschiede übersehen. Bei Punktwolken beeinflusst die Punktdichte das Ergebnis. Abstände ≤ {tol} mm zählen als null. „Boden und Mitte“ verschiebt B und kann einen Lageversatz verdecken. Keine automatische Registrierung. Die Dateien bleiben unverändert.',
    dev_side: '{side}: {size} {unit}, oben {up}',
    dev_side_unknown: '{side}: Rohmaße {size}, Einheit unbestätigt',
    dev_unit: 'Bestätige die Einheit von A unter „Info“ und wähle hier die Einheit von B, falls sie fehlt. Vergleiche die Rohmaße mit einem bekannten Maß.',
    dev_busy: 'Messung läuft…',
    dev_cancelled: 'Messung abgebrochen.',
    dev_kind: 'Verwende zwei statische Netze oder zwei Punktwolken. Gemischte Geometrie, Pfade, Splats, Instanzen und animierte Modelle werden nicht unterstützt.',
    dev_degenerate: 'Ein Netz enthält ein Dreieck ohne Fläche. Verwende Netze mit gültigen Dreiecken.',
    dev_coords: 'Die Geometrie enthält ungültige Koordinaten oder überschreitet den unterstützten Koordinatenbereich.',
    dev_limit: 'Je Datei sind bis zu {verts} Eckpunkte und {faces} Dreiecke zulässig. Verwende kleinere Modelle.',
    dev_budget: 'Für diese Geometrie waren zu viele Abstandsberechnungen nötig. Verwende ein einfacheres Modell.',
    dev_timeout: 'Die Abweichungskarte hat ihr Zeitlimit erreicht. Es liegt kein Ergebnis vor.',
    dev_exploded: 'Setze das Modell zuerst wieder zusammen.',
    dev_failed: 'Die Abstandsberechnung konnte nicht abgeschlossen werden.',
    dev_stats: '{dir} · {n} Stichpunkte · RMS {rms} mm · Max. {max} mm · {over} über Toleranz',
    print_title: '3D-Druckprüfung',
    print_mode: 'Prüfung',
    print_walls: 'Wandstärke',
    print_geometry: 'Druckgeometrie',
    print_threshold: 'Mindestwandstärke (mm)',
    print_direction: 'Druckrichtung',
    print_model_up: 'Aufwärtsachse des Modells',
    print_angle: 'Überhangwinkel zur Senkrechten (°)',
    print_run: 'Prüfen',
    print_wall_method: 'Pinke Markierungen zeigen dünne Messpunkte. Gemessen wird von jeder Dreiecksmitte entlang der nach innen gerichteten Normalen im selben Netz. Die Prüfung umfasst ausgeblendete Teile. Nach innen gerichtete Hüllen, auch mögliche Hohlräume, erfordern eine weitere Prüfung. Kleine Merkmale zwischen Messpunkten können unentdeckt bleiben.',
    print_geometry_method: 'Die Angaben umfassen ausgeblendete Teile. Gelb zeigt Überhänge oberhalb der tiefsten Ebene. Orange und Violett zeigen offene und nicht-mannigfaltige Kanten. Grün zeigt Eckpunkte mit getrennten Flächenfächern. Blau zeigt entartete Dreiecke. Nach innen gerichtete Hüllen können Hohlräume sein. Überschneidungen, Stützstrukturen und Druckereinstellungen erfordern eine eigene Prüfung.',
    print_finding: 'Art der Markierung',
    print_finding_number: 'Befundnummer',
    print_thin: 'Dünne Messpunkte',
    print_overhang: 'Überhänge',
    print_open: 'Offene Kanten',
    print_nonmanifold: 'Nicht-mannigfaltige Kanten',
    print_pinch: 'Eckpunkte mit getrennten Flächenfächern',
    print_degenerate: 'Entartete Dreiecke',
    print_value: 'Messwert {value} {unit}',
    print_running: 'Prüfung läuft…',
    print_changed: 'Das Modell wurde geändert. Starte die Prüfung erneut.',
    print_assembled: 'Stoppe die Animation und setze das Modell wieder zusammen.',
    print_units: 'Bestätige vor der Wandstärkenmessung die Einheit unter „Info“ oder „Bearbeiten“.',
    print_kind: 'Verwende ein statisches Dreiecksnetz. Punktwolken, Pfade, gemischte Geometrie, Instanzen und animierte Modelle werden nicht unterstützt.',
    print_coords: 'Das Modell enthält ungültige Koordinaten oder überschreitet den unterstützten Koordinatenbereich.',
    print_limit: 'Das Modell überschreitet die Prüfgrenze von 25.000 Eckpunkten oder 25.000 Dreiecken.',
    print_budget: 'Die Prüfung hat ihr Zeit- oder Abfragelimit erreicht. Es liegt kein Ergebnis vor.',
    print_error: 'Die Prüfung wurde nicht abgeschlossen. Es liegt kein Ergebnis vor.',
    print_coverage: '{checked} Dreiecke ausgewertet, {unresolved} ungeklärt.',
    print_partial: 'Teilergebnis. Die ungeklärten Bereiche müssen weiter geprüft werden.',
    print_display_limit: 'Die Ansicht markiert lokalisierbare Befunde, bis zu 1.000 pro Art.',
    print_wall_result: '{thin} Messpunkte unter der Mindestwandstärke.',
    print_geometry_result: '{overhang} Überhangflächen, {open} offene Kanten, {nonmanifold} nicht-mannigfaltige Kanten, {pinch} Eckpunkte mit getrennten Flächenfächern, {flipped} Kanten mit uneinheitlicher Orientierung, {degenerate} entartete Dreiecke, {inverted} nach innen gerichtete Hüllen.',
    dev_offset: 'Verschiebung von B in den ausgerichteten Achsen (X, Y, Z): {offset} mm.',
    parts: 'Teile',
    parts_visible: '{v} / {n} sichtbar',
    all: 'Alle',
    none: 'Keine',
    invert: 'Umkehren',
    color_by_part: 'Farbe je Teil',
    tip_color_by_part: 'Jedes Teil in einer eigenen Farbe',
    tip_tint_shading: 'Farbe je Teil gibt es nur im Look Original',
    studio_unlit: 'Dieser Look ist unbeleuchtet: Studio-Lichter ändern hier nichts',
    studio_points_no_shadow: 'Punkte und Splats werfen keinen Schatten',
    tip_needs_selection: 'Wähle zuerst ein Teil',
    layer_upto: 'Bis Schicht {n} / {total}',
    layer_travel: 'Leerfahrten zeigen',
    parts_hint: 'Klick ins Bild wählt ein Teil. Doppelklick auf eine Zeile zeigt nur dieses Teil.',
    parts_more: '… und {n} weitere (Liste auf {max} begrenzt; die Knöpfe neben der Liste gelten für alle Teile).',
    visible_label: 'Sichtbar: {name}',
    s_size: 'Dateigröße',
    s_triangles: 'Dreiecke',
    s_vertices: 'Vertices',
    s_points: 'Punkte',
    s_parts: 'Teile',
    s_objects: 'Objekte',
    s_extent: 'Ausdehnung X × Y × Z',
    s_height: 'Höhenbereich',
    s_grid: 'Rasterweite',
    s_texture: 'Textur',
    s_texture_n: '{n} Bilder',
    s_unit: 'Einheit',
    s_load: 'Ladezeit',
    unit_gltf: 'Meter (glTF)',
    unit_stl: 'unbekannt (meist mm)',
    unit_unknown: 'nicht gespeichert (Meter angenommen)',
    unit_short_stl: 'Einh.',
    unit_gcode: 'Millimeter (G-Code)',
    unit_fbx_file: '{unit} (aus der FBX-Datei)',
    unit_fbx_guess: 'Zentimeter (FBX-Standard; die Datei sagt es nicht)',
    u_micron: 'Mikrometer (laut Datei)',
    u_millimeter: 'Millimeter (laut Datei)',
    u_centimeter: 'Zentimeter (laut Datei)',
    u_inch: 'Zoll (laut Datei)',
    u_foot: 'Fuß (laut Datei)',
    u_meter: 'Meter (laut Datei)',
    part_mesh: 'Teil',
    part_points: 'Punkte',
    part_lines: 'Linien',
    preset: 'Blick',
    pv_all: 'Alles zeigen (R)',
    pv_hero: 'Hero',
    pv_iso: 'Isometrisch',
    pv_front: 'Vorne',
    pv_back: 'Hinten',
    pv_left: 'Links',
    pv_right: 'Rechts',
    pv_top: 'Oben',
    pv_bottom: 'Unten',
    tip_preset: 'Blick wählen (Tasten 1 bis 8, R zeigt alles)',
    measure: 'Messen',
    tip_measure: 'Abstand zwischen zwei Punkten auf der Oberfläche messen (M)',
    compare: 'Vergleich',
    tip_compare: 'A mit einer zweiten Datei B nebeneinander vergleichen',
    cmp_canvas_label: 'Zweite 3D-Ansicht (B) des Vergleichs',
    cmp_link: 'Kameras koppeln',
    cmp_physical: 'Maßstabsgetreu vergleichen',
    cmp_physical_active: 'Gemeinsamer Maßstab in {unit}.',
    cmp_physical_unconfirmed: 'Für jedes Modell mit unbestätigten Maßen eine Einheit wählen.',
    cmp_unit_a: 'Einheit für A',
    cmp_unit_b: 'Einheit für B',
    cmp_unit_unconfirmed: 'Unbestätigt',
    load_budget_title: 'Dieses Modell öffnen?',
    load_budget_combined: 'Einschließlich {resident} bereits geladener Modelle oder laufender Decoder: {bytes} Eingabedaten, etwa {geo} glTF-Geometrie und {tex} für {n} Texturen, mit {tris} Dreiecken und {points} Punkten.',
    load_replace_budget: 'Diese Datei ({size}) und die bereits geladenen Dateien ({resident}) überschreiten die Grenze von {max}.',
    keep_gltf_neighbors: 'Zum erneuten Öffnen die glTF zusammen mit ihren Begleitdateien ablegen.',
    bom_csv_scope: 'Teile für den CSV-Export',
    bom_csv_all: 'Alle Teile',
    bom_csv_visible: 'Sichtbare Teile',
    bom_csv_save: 'Stückliste speichern (CSV)…',
    bom_csv_note: 'Sichtbare Teile berücksichtigt ausgeblendete Teile, Isolierung und Größenfilter. Die Suche wirkt nur in der Tabelle.',
    bom_csv_length: 'Länge',
    bom_csv_width: 'Breite',
    bom_csv_height: 'Höhe',
    bom_csv_assumed: '{unit} (angenommen)',
    bom_csv_failed: 'Die Stückliste konnte nicht gespeichert werden.',
    bom_csv_prepare: 'CSV vorbereiten',
    bom_csv_working: 'Stückliste wird vorbereitet…',
    bom_csv_ready: 'Die Stückliste kann gespeichert werden.',
    bom_csv_saved: 'Stückliste gespeichert.',
    bom_csv_save_retry: 'Das Speichern ist fehlgeschlagen. Die Stückliste kann erneut gespeichert werden.',
    bom_csv_limit: 'Diese Stückliste überschreitet die Exportgrenze. Wähle sichtbare Teile für eine kleinere Liste.',
    bom_size_export: 'Sie bleiben in der Stückliste und in 3D-Exporten. Eine CSV sichtbarer Teile lässt sie weg.',
    export_worker_failed: 'Der Export konnte nicht im Hintergrund ausgeführt werden.',
    export_geometry_limit: 'Die Geometrie überschreitet die Speichergrenze für diesen Export.',
    export_name_limit: 'Ein Teilename überschreitet die zulässige Länge für den Export.',
    edge_check: 'Netzfehler lokalisieren',
    edge_clear: 'Netzfehler ausblenden',
    edge_group: 'Teil und Fehlertyp',
    edge_number: 'Kantennummer',
    edge_jump: 'Zur Kante springen',
    edge_open: 'Offene Kanten',
    edge_nonmanifold: 'Nicht-mannigfaltige Kanten',
    edge_pause_animation: 'Die Animation anhalten, um die aktuelle Pose zu prüfen.',
    edge_clipped: 'Diese Kante liegt außerhalb des sichtbaren Schnitts.',
    edge_no_mesh: 'Keine sichtbaren statischen Netze zum Prüfen.',
    edge_running: 'Sichtbare Netze werden geprüft…',
    edge_counts: 'Quellnetze enthalten {open} offene und {nonmanifold} nicht-mannigfaltige Kanten.',
    edge_shown: '{n} Kantenpositionen markiert.',
    edge_colors: 'Offene Kanten sind orange. Nicht-mannigfaltige Kanten sind violett.',
    edge_skipped: '{n} sichtbare Teile wurden übersprungen (Punkte, Linien oder verformbare Netze).',
    edge_incomplete: 'Die Prüfung oder die Anzeige der Kanten ist unvollständig.',
    edge_error: 'Netzfehler konnten nicht lokalisiert werden. {why}',
    cmp_choose_b: 'B wählen…',
    cmp_replace_b: 'B ersetzen…',
    cmp_close_b: 'B schließen',
    cmp_a_empty: 'A: keine Datei',
    cmp_b_empty: 'B: zweite Datei wählen oder auf diese Hälfte ziehen',
    cmp_unnamed: '(ohne Namen)',
    cmp_head: '{side} · {name} · {type} · {size}',
    cmp_zoom_tip: 'Zoom seit Einpassen. Klick oder R passt die Ansicht ein.',
    cmp_units_differ: 'Die Einheiten weichen ab: A ist in {a}, B ist in {b}. Beide werden wie gespeichert gezeichnet, nichts wird skaliert; die Größen sind so nicht direkt vergleichbar.',
    cmp_nums_title: 'Zahlen: A und B',
    cmp_nums_cols: 'A|B|B abzüglich A',
    cmp_n_tris: 'Dreiecke',
    cmp_n_parts: 'Teile',
    cmp_n_size_x: 'Größe X',
    cmp_n_size_y: 'Größe Y',
    cmp_n_size_z: 'Größe Z',
    cmp_n_volume: 'Volumen',
    cmp_nums_nolen: 'Für den Vergleich von Größen und Volumen brauchen beide Modelle dieselbe bestätigte Einheit.',
    cmp_nums_foot: 'Die Differenz ist B minus A. A verwendet die aktuelle Arbeitskopie, B die geladene Geometrie. Volumen gibt es für geschlossene Netze bis 500.000 Dreiecke.',
    cmp_units_assumed: 'Mindestens eine Einheit ist unbestätigt. Der jeweilige Kopf zeigt Rohmaße. Bestätige die Einheiten, um Maße zu vergleichen oder Abstände zu messen.',
    cmp_usdz: 'Eine USDZ-Datei lässt sich hier nicht anzeigen, also auch nicht als zweite Datei.',
    cmp_busy: 'Eine andere Datei wird gerade geöffnet. Danach noch einmal versuchen.',
    cmp_volume_failed: 'Das Volumen von Modell B konnte nicht berechnet werden.',
    load_wait_decode: 'Warte, bis der vorherige Decoder seinen Speicher freigibt…',
    load_scene_limit: 'Diese glTF-Szene hat zu viele Objekte, verschachtelte Gruppen oder Instanzplatzierungen.',
    load_geometry_limit: 'Die geschätzte dekodierte glTF-Geometrie im Speicher ({geo}) überschreitet die Grenze von {max}.',
    load_worker_failed: 'Die glTF-Datei konnte nicht im Hintergrund vorbereitet werden.',
    cmp_too_big_sum: 'A ({a}) und B ({b}) zusammen sind mehr als die {max}, die in den Speicher passen. A schließen oder eine kleinere Datei wählen.',
    cmp_gate_title: 'Zweite Datei öffnen?',
    cmp_b_look: 'Schattierung B',
    cmp_b_opacity: 'Deckkraft B',
    cmp_overlay: 'Überlagerung',
    cmp_overlay_tip: 'B in A in einer Ansicht: A grau, B orange',
    cmp_align_origin: 'Gleicher Ursprung',
    cmp_align_floor: 'Boden und Mitte',
    cmp_align_tip: 'Wo B steht: gleicher Ursprung oder Boden und Mitte',
    cmp_sticks_b: 'Zeigen, was B dazu bringt',
    cmp_sticks_a: 'Zeigen, was A über B hinaus hat',
    cmp_legend_b: 'Grau: A, oder gleich wie B. Orange: B über A hinaus.',
    cmp_legend_a: 'Orange: B, oder gleich wie A. Grau: A über B hinaus.',
    cmp_replace_budget: 'Beim Ersetzen passen beide B-Modelle zusammen nicht in das Ladebudget. Schließe B zuerst, um diese Datei zu laden.',
    cmp_overlay_note: 'Die Überlagerung ist nur sinnvoll, wenn beide Dateien denselben Ursprung und dieselbe Einheit haben (typisch für zwei Fassungen einer CAD-Datei, nicht für Scans). Es wird nichts automatisch skaliert oder ausgerichtet. Genau aufeinanderliegende Flächen gelten als gleich; Teile von B innerhalb von A bleiben verdeckt.',
    cmp_section_note: 'Der Schnitt trennt A und B an derselben Stelle der Welt; sein Bereich umfasst beide.',
    cmp_gate_text: 'A und B zusammen sind {size} groß. Beide werden im Speicher entpackt und brauchen ein Mehrfaches davon. B trotzdem laden?',
    measure_hint: 'Zwei Punkte auf der Oberfläche anklicken. Erneut klicken beginnt neu, Esc beendet.',
    measure_no_surface: 'Diese Datei hat keine Dreiecksfläche zum Messen (Punktwolken und Linien lassen sich nicht messen).',
    m_distance: 'Abstand',
    m_delta: 'Entlang X, Y, Z',
    save_image: 'Bild speichern',
    tip_save_image: 'Die aktuelle Ansicht als PNG-Datei speichern',
    save_failed: 'Das Bild konnte hier nicht gespeichert werden.',
    section_title: 'Schnitt',
    sec_off: 'Aus',
    sec_axis: 'Schnitt entlang',
    sec_pos: 'Lage',
    sec_flip: 'Seite wechseln',
    shading_title: 'Darstellung',
    shading: 'Schattierung',
    sh_original: 'Original',
    sh_solid: 'Einfarbig grau',
    sh_normals: 'Normalen',
    sh_xray: 'Röntgen',
    sh_matcap: 'Matcap',
    sh_flat: 'Facettiert',
    sh_vertex: 'Vertexfarben',
    opacity: 'Deckkraft',
    texsize: 'Texturgröße',
    ts_full: 'Voll',
    ts_4096: 'Höchstens 4096 px',
    ts_2048: 'Höchstens 2048 px',
    ts_1024: 'Höchstens 1024 px',
    s_texmem: 'Texturspeicher',
    filter: 'Teile filtern',
    filter_ph: 'Nach Name filtern',
    filter_none: 'Kein Teil passt.',
    anim_play: 'Abspielen',
    anim_pause: 'Pause',
    anim_clip: 'Animation',
    anim_title: 'Animation',
    drop_title: 'Eine 3D-Datei hier ablegen',
    drop_title_replace: 'Zum Öffnen dieser Datei ablegen',
    drop_formats: 'Unterstützt: {list}',
    drop_hint: 'Dateien lassen sich aus dem Finder oder jedem Ordner hereinziehen, auch nacheinander: jede ersetzt die Ansicht.',
    pick_file: 'Datei wählen …',
    pick_folder: 'Ordner wählen …',
    reading_folder: 'Der Ordner wird gelesen …',
    tip_pick_folder: 'Das erste Modell im Ordner öffnen.',
    open_file: 'Andere Datei öffnen …',
    tip_open_file: 'Eine Datei von überall öffnen (oder auf die Ansicht ziehen)',
    unsupported_file: 'Das Format .{ext} wird hier nicht unterstützt. Unterstützt: {list}.',
    unsupported_step: 'STEP-Dateien (.{ext}) öffnen im Begleit-Plugin STEP Viewer 3D. Installieren und die Datei dort aus dem Dateibaum öffnen oder dort ablegen.',
    drop_more: '{n} weitere Datei(en) wurden ignoriert: Dateien einzeln ablegen.',
    drop_nothing: 'Nichts zu öffnen: Das Abgelegte enthielt keine Dateien.',
    too_big: 'Diese Datei ist {size} groß. Dateien über {max} lassen sich hier nicht lesen (Speichergrenze des Browsers).',
    read_failed: 'Die Datei konnte nicht gelesen werden: {why}',
    big_gate: 'Diese Datei ist {size} groß. Das Laden kann dauern und mehrere GB Speicher brauchen.',
    load_anyway: 'Trotzdem laden',
    budget_gate: 'Beim Öffnen von {bytes} Eingabedaten werden etwa {geo} für glTF-Geometrie und {tex} für {n} Texturen benötigt, mit {tris} Dreiecken und {points} Punkten.',
    budget_note: 'Geschätzte glTF-Last: {geo} Geometrie und {tex} für {n} Texturen, mit {tris} Dreiecken und {points} Punkten.',
    cancel: 'Abbrechen',
    s_name: 'Datei',
    start_title: 'Eine 3D-Datei öffnen',
    toolbar_label: 'Werkzeugleiste',
    side_title: 'Seitenleiste',
    side_close: 'Seitenleiste schließen',
    side_empty: 'Eine Datei öffnen, um hier Kennzahlen und Einstellungen zu sehen.',
    more: 'Mehr ▾',
    more_tip: 'Mehr: Ordner öffnen, alles zurücksetzen',
    resizer_label: 'Seitenleiste verbreitern (Pfeiltasten; Doppelklick: zurück)',
    waiting: 'Warte auf die Datei …',
    gl_lost: 'Der Grafikkontext ging verloren (z. B. nach einem GPU-Reset). Die Ansicht kommt zurück, sobald das System ihn wiederherstellt.',
    gl_unavailable: 'WebGL ist hier nicht verfügbar, 3D-Modelle können nicht gezeichnet werden.',
    canvas_label: '3D-Ansicht. Pfeiltasten verschieben die Ansicht, Plus und Minus zoomen, R setzt sie zurück.',
    loading: 'Lade {type} ({size}) …',
    loading_pct: 'Lese {type} ({size}) … {pct} %',
    empty: 'Die Datei ist leer (0 Byte). Sie wird vielleicht noch geschrieben, oder das Schreiben brach ab.',
    glb_draco: 'Der Draco-Decoder konnte hier nicht laufen: {why}',
    ktx2_blocked: '{n} KTX2-Textur(en) lassen sich in diesem Frame nicht dekodieren (der Basis-Decoder braucht dynamischen Code, den Orca Plugins nicht erlaubt); das Modell wird ohne sie gezeigt. Eine .glb mit PNG- oder JPEG-Texturen zeigt sie.',
    fbx_unit_odd: 'Die Datei nennt einen Einheitsfaktor von {v} (Zentimeter pro Einheit), der keiner der üblichen Einheiten entspricht; die Zahlen werden als Zentimeter gezeigt.',
    gcode_part_extrusion: 'Extrusionsbewegungen',
    gcode_part_travel: 'Leerfahrten',
    gcode_reading: 'Der G-Code wird gelesen … {pct} %',
    gcode_info: 'Werkzeugweg: {layers} Schicht(en), {ext} Extrusionssegmente, {trv} Leerfahrt-Segmente (ein verborgenes Teil), {fil} Filament auf der E-Achse gezählt. Nicht gelesen: Werkzeugwechsel, Firmware-Rückzug, Temperaturen.',
    gcode_truncated: 'Die Datei hat mehr Bewegungen, als dieser Viewer zeichnet ({n}); nur die ersten {n} Segmente werden gezeigt (das Ende des Drucks fehlt).',
    gcode_arcs: '{n} Bogen/Bögen in einer anderen Ebene als XY wurden als Geraden gezeichnet.',
    gcode_none: 'In diesem G-Code wurden keine Bewegungen gefunden.',
    xyz_none: 'In dieser Datei wurden keine Punkte gefunden (erwartet: Zeilen mit x y z oder x y z r g b).',
    obj_bad_faces: '{n} Dreieck(e) wurden ausgelassen: ihre Flächen nennen Eckpunkte, die nicht in der Datei stehen.',
    why_memory: 'Für diese Datei reicht der Speicher hier nicht.',
    why_damaged: 'Die Datei ist beschädigt (ihr Aufbau passt nicht zu dem, was sie über sich sagt).',
    binary_as_text: 'Das sieht nach einer Binärdatei aus, die Orca als Text übergeben hat, sie lässt sich so nicht getreu lesen. Die Datei stattdessen auf die Ansicht ziehen (oder Andere Datei öffnen …).',
    unexpected_error: 'Etwas ist schiefgegangen: {why}',
    ply_ambiguous: 'Der PLY-Kopf enthält doppelte oder widersprüchliche Felddefinitionen.',
    ply_bad_face: 'Eine PLY-Fläche verweist auf einen fehlenden oder ungültigen Eckpunkt.',
    ply_short: 'Der PLY-Kopf verspricht {declared} Datenzeilen, die Datei hat aber {actual}: sie ist abgeschnitten oder die Zahlen stimmen nicht, das Gezeigte kann unvollständig oder falsch sein.',
    xyz_comma: '{n} Zeile(n) hatten ein Dezimalkomma und wurden so gelesen.',
    gltf_bad_json: 'Diese .gltf-Datei ist kein gültiges JSON.',
    gltf_missing_files: 'Diese .gltf verweist auf {n} getrennte Datei(en), die nicht mit ihr abgelegt wurden: {list}. Die .gltf zusammen mit diesen Dateien (oder mit ihrem Ordner) auf die Ansicht ziehen, oder eine .glb benutzen.',
    gltf_missing_images: '{n} Bilddatei(en) wurden nicht gefunden ({list}); die Flächen, die sie brauchen, erscheinen ohne Textur.',
    folder_truncated: 'Der Ordner hat mehr als {n} Dateien; nur die ersten {n} (zuerst die obersten) wurden gelesen.',
    gltf_short_buffer: 'Die Datei {name} ist kürzer, als die .gltf angibt: sie ist unvollständig.',
    fmt_fbx: 'FBX: Szenen aus Blender, Maya und Spiele-Engines (Netze, Materialien, eingebettete Texturen, Animation); Einheit und Oben-Achse werden aus der Datei gelesen.',
    fmt_pcd: 'PCD, XYZ: Punktwolken (Point Cloud Library und einfacher Text), mit Farben, wenn die Datei sie hat.',
    fmt_blend: 'Blender (.blend): Netze, Teile, Farben sowie Metall und Rauheit des Materials werden gezeigt; die Datei wird nur gelesen, Änderungen gehen in eine exportierte Kopie (GLB, OBJ, STL), nie zurück in die .blend.',
    blend_not_blend: 'Das ist keine Blender-Datei (sie beginnt nicht mit „BLENDER“ und ist weder mit zstd noch mit gzip gepackt).',
    blend_old: 'Diese Blender-Datei stammt aus Version {version}; Versionen vor 2.80 werden nicht unterstützt. In Blender 2.80 oder neuer öffnen und neu speichern.',
    blend_new_format: 'Diese Blender-Datei nutzt das Dateiformat von Blender 5.0 oder neuer ({header}), das dieser Viewer noch nicht lesen kann. In Blender 4.x speichern („Speichern unter“) oder aus Blender ein GLB exportieren.',
    blend_truncated: 'Die Blender-Datei ist abgeschnitten (sie endet zu früh); vielleicht wurde sie nicht vollständig kopiert oder geladen.',
    blend_corrupt: 'Die Blender-Datei ist beschädigt oder hat einen Aufbau, den dieser Viewer nicht kennt ({stage}).',
    blend_too_large: 'Die Blender-Datei ist zu groß, um sie hier sicher zu öffnen (entpackt mehr als etwa 600 MB oder zu viele Teile oder Dreiecke).',
    blend_zstd_bad: 'Die gepackten Daten der Blender-Datei sind beschädigt (zstd).',
    blend_dictionary: 'Die Blender-Datei nutzt ein zstd-Wörterbuch, das nicht unterstützt wird.',
    blend_no_mesh: 'Die Blender-Datei enthält keine Netz-Objekte zum Anzeigen (nur Kameras, Lichter oder Objekte, die kein Netz sind).',
    blend_readonly: 'Blender-Datei: nur zur Ansicht. Dieser Viewer kann Änderungen nicht in eine .blend zurückschreiben; über den Export bekommst du eine Kopie (GLB, OBJ oder STL).',
    blend_modifiers: '{n} Objekt(e) haben Modifikatoren (Abschrägen, Unterteilung, Spiegeln ...). Sie werden nicht angewendet, die Objekte zeigen das Netz vor den Modifikatoren.',
    blend_ignored: 'Nicht gezeigt: {cameras} Kamera(s), {lights} Licht(er), {other} andere(s) Objekt(e) (Kurven, Text, Armaturen ...), Animation und Texturen.',
    blend_textured: '{n} Material(ien) beziehen ihre Farbe aus einem Bild oder Node; stattdessen gilt die einfache Grundfarbe.',
    blend_instances: '{n} Objekt(e) sind Sammlungs-Instanzen; ihr Inhalt wird nicht gezeigt.',
    blend_no_material: '{n} Teil(e) haben kein Material und erscheinen grau.',
    blend_backdrop: '{n} sehr große Hilfsfläche(n) ({names}) sind beim Start ausgeblendet und nicht im Bildausschnitt; im Teilebaum einschaltbar.',
    fmt_gcode: 'G-Code: der Werkzeugweg eines Drucks, nach Höhe gefärbt, mit Bögen; Leerfahrten sind ein verborgenes Teil; der Reiter „Schichten“ zeigt den Druck bis zu einer Schicht.',
    fmt_gltf: 'GLTF: die Textform von glTF; ihre getrennten Dateien (.bin, Bilder) werden gelesen, wenn sie zusammen mit ihr abgelegt werden, oder aus einem abgelegten Ordner.',
    explode: 'Auseinanderziehen',
    part_opacity: 'Gewähltes Teil',
    tip_fit: 'Auf das gewählte Teil zoomen, oder alles zeigen (F)',
    drop_examples: 'Oder ein Beispiel ausprobieren:',
    ex_table: 'Tischszene',
    ex_torus: 'Torus',
    ex_cloud: 'Punktwolke',
    fmt_glb: 'GLB / glTF: Szenen mit Teilen, Materialien, Texturen und Animationen; das beste Format zum Ansehen.',
    fmt_ply: 'PLY: Netze und Punktwolken von Scannern und Fotogrammetrie (Gaussian-Splat-Dateien erscheinen auch als Splats).',
    fmt_splat: 'SPLAT, SPZ: Gaussian-Splat-Szenen (als Splats gezeigt; „Zeigen als“ unter Darstellung schaltet auf Punkte um).',
    fmt_stl: 'STL: einfache Dreiecke aus CAD und 3D-Druck, ohne Farben.',
    fmt_obj: 'OBJ: Netze mit benannten Gruppen; Farben nur über eine separate Materialdatei.',
    fmt_3mf: '3MF: 3D-Druck mit Farben und Einheiten; Slicer-Projekte (Bambu Studio, Orca Slicer) öffnen ebenfalls.',
    splat_mode: 'Zeigen als',
    sm_splat: 'Splats',
    sm_points: 'Farbige Punkte',
    splat_failed: 'Der Splat-Renderer konnte hier nicht starten ({why}); die Datei wird als farbige Punkte gezeigt.',
    splat_dropped: 'Ein Werkzeug hat die Punkte verändert, deshalb sind die Splats aus; die Datei erneut öffnen, um sie zu sehen.',
    cannot_read: 'Diese {type}-Datei ({size}) lässt sich nicht lesen. Vermutlich ist sie unvollständig (wird noch geschrieben) oder beschädigt.',
    no_geometry: 'Die Datei enthält keine Geometrie (keine Dreiecke, Punkte oder Linien).',
    bad_coords: 'Die Datei enthält keine gültigen Koordinaten (leer oder nicht endlich). Vermutlich ist sie abgeschnitten oder beschädigt.',
    no_triangles: 'Die STL-Datei enthält keine Dreiecke.',
    usdz_usdc: 'USDZ ({size}) hat seine Szene als binäres USD (.usdc). Die für Plugins verfügbare Bibliothek (three.js) kann das nicht lesen: ihr USD-Lader liest nur Text-USD und liefert für .usdc eine leere Szene, deshalb wird die Datei nicht geöffnet statt leer gezeigt. Datei im Finder markieren und die Leertaste drücken (Apple AR Quick Look), oder die Szene als .glb exportieren.',
    usdz: 'USDZ ({size}) kann hier nicht gezeigt werden. Das Format ist für Apple AR Quick Look gedacht: Datei im Finder markieren und die Leertaste drücken. Eine .glb derselben Szene ist hier meist die bessere Datei.',
    as_text: 'Die Datei kam als Text an; der Viewer braucht die Rohdaten.',
    unsupported: 'Das Format .{type} wird nicht unterstützt.',
    warn_big_mesh: 'Großes Netz ({n} Dreiecke): Drehen kann ruckeln. Das Mesh aus lassen.',
    warn_many_points: 'Viele Punkte ({n}): Drehen kann ruckeln. Eine kleinere Punktgröße hilft.',
    threemf_no_model: '3MF: kein 3D-Modell (3D/3dmodel.model) im Archiv.',
    threemf_main_elsewhere: '3MF: Hauptmodell nicht an der üblichen Stelle ({name}).',
    ext_slice: 'Slice-Erweiterung: Schnittebenen werden nicht gezeichnet.',
    ext_beam: 'Beam Lattice: Gitterstäbe werden nicht gezeichnet.',
    ext_beam_balls: 'Beam Lattice (Kugeln): wird nicht gezeichnet.',
    ext_slicer: 'Slicer-Metadaten (Namen, Einstellungen, Extruder) werden nicht ausgewertet.',
    ext_unknown: 'Erweiterung wird nicht gezeichnet: {uri}',
    threemf_paint: 'Bemalte Farben (Mehrfarbdruck): {n} Dreiecke erscheinen in der Filamentfarbe, mit der sie bemalt sind; {k} sind feiner bemalt, als dieser Viewer zeigt, und behalten die Farbe des Teils.',
    ext_missing: '{n} Teiledatei(en) oder Objekt(e), auf die das Modell verweist, fehlen im Paket: diese Teile werden nicht gezeigt.',
    threemf_too_large: '3MF: Das Paket ist zu groß, um es sicher zu öffnen (mehr als etwa 0,9 GB entpackt oder zu viele Teile).',
    threemf_cyclic: '3MF: Die Objekte verweisen im Kreis aufeinander oder sind zu tief verschachtelt.',
    ext_required: 'Erweiterungen, die die Datei verlangt: {list}'
  }
}
Object.assign(STRINGS.en, EXPORT_STRINGS.en) // the export section is shared with the STEP viewer
Object.assign(STRINGS.de, EXPORT_STRINGS.de)
Object.assign(STRINGS.en, TOOLS_STRINGS.en) // the Edit tab is shared with the other viewer
Object.assign(STRINGS.de, TOOLS_STRINGS.de)
Object.assign(STRINGS.en, SESSION_STRINGS.en) // the kept-file note is shared with the other viewer
Object.assign(STRINGS.de, SESSION_STRINGS.de)
Object.assign(STRINGS.en, STUDIO_STRINGS.en) // the Studio section is shared with the other viewer
Object.assign(STRINGS.de, STUDIO_STRINGS.de)
Object.assign(STRINGS.en, PARTINFO_STRINGS.en) // the part card and measuring parts are shared with the other viewer
Object.assign(STRINGS.de, PARTINFO_STRINGS.de)
Object.assign(STRINGS.en, MEASURE_STRINGS.en) // Measure+ (list, chain, tab) is shared with the other viewer
Object.assign(STRINGS.de, MEASURE_STRINGS.de)
Object.assign(STRINGS.en, CHROME_STRINGS.en) // the toolbar, tabs and measuring bar are shared with the other viewer
Object.assign(STRINGS.de, CHROME_STRINGS.de)

export function pickLocale(tag) {
  return /^de(\b|-|_)/i.test(String(tag || '')) ? 'de' : 'en'
}

/** t(key, vars): the key in the locale, else English, else the key itself. */
export function makeT(locale) {
  const table = STRINGS[locale] || STRINGS.en
  return (key, vars) =>
    String(table[key] ?? STRINGS.en[key] ?? key).replace(/\{(\w+)\}/g, (_, n) => (vars && vars[n] !== undefined ? String(vars[n]) : ''))
}

// ---------- number formats ----------
const SMALLER = { m: ['cm', 100], cm: ['mm', 10], in: ['mm', 25.4], ft: ['in', 12] } // the next smaller unit and how many of it make one
function volumeText(v, u, power, tag) {
  const sig = (x) => {
    const a = Math.abs(x)
    if (!(a >= 1e-9)) return '0'
    const d = a >= 100 ? 0 : Math.min(9, Math.max(0, 2 - Math.floor(Math.log10(a))))
    return Number(x.toFixed(d)).toLocaleString(tag, { maximumFractionDigits: d })
  }
  const small = SMALLER[u]
  if (small && Math.abs(v) > 0 && Math.abs(v) < (power === 3 ? 0.01 : 0.001)) return `${sig(v * small[1] ** power)} ${small[0]}${power === 3 ? '³' : '²'}`
  return `${sig(v)} ${u}${power === 3 ? '³' : '²'}`
}

export function makeFormat(locale) {
  const tag = locale === 'de' ? 'de-DE' : 'en-US'
  const nf = new Intl.NumberFormat(tag)
  return {
    int: (n) => nf.format(Math.round(n)),
    mb: (b) => (b < 1e6 ? (b / 1e3).toLocaleString(tag, { maximumFractionDigits: 1 }) + ' KB' : (b / 1e6).toLocaleString(tag, { maximumFractionDigits: 2 }) + ' MB'),
    dur: (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toLocaleString(tag, { maximumFractionDigits: 1 })} s`),
    // three significant digits (never fewer than the whole part), so 0.045 m stays 0.045 and 1.2e-4 stays 0.00012; noise below a micro-unit is zero
    len: (v) => {
      const a = Math.abs(v)
      if (Number.isNaN(v)) return '–' // not a number: say so, not 0
      if (!(a >= 1e-6)) return '0'
      const digits = a >= 100 ? 0 : Math.min(9, Math.max(0, 2 - Math.floor(Math.log10(a))))
      const r = Number(v.toFixed(digits))
      return (r === 0 ? 0 : r).toLocaleString(tag, { maximumFractionDigits: digits })
    },
    // a volume or an area in the model's unit; a small one in the next smaller unit (0.00012 m3 is 120 cm3)
    vol: (v, u) => volumeText(v, u, 3, tag),
    area: (v, u) => volumeText(v, u, 2, tag),
  }
}

/** A round grid step (1, 2, 5 x 10^n) giving roughly a dozen cells across `extent`. */
export function niceStep(extent) {
  const raw = Math.max(extent, 1e-9) / 12
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const f = raw / p
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p
}

/** Hue (0..1) of part i: golden-angle steps keep neighbours apart. */
export function partHue(i) {
  return ((i * 137.508) % 360) / 360
}

/** Which axis points up when the file does not say: glTF is y-up; CAD and 3D-printing formats are z-up. */
export function defaultUp(type) {
  return type === 'stl' || type === '3mf' || type === 'gcode' ? 'z' : 'y' // printing formats have Z up
}

/** The color of a point is stored as the DC term of spherical harmonics (f_dc_*): a splat file, or a point cloud from the same tools. */
export function hasSphericalHarmonicColor(head) {
  return /property float f_dc_0/.test(head)
}

/** A 3D Gaussian splat PLY: the training tools' properties (color from f_dc_*, opacity, scale_*, rot_*), not just any point cloud with a color. */
export function isGaussianSplatHeader(head) {
  return /property float f_dc_0\b/.test(head) && /property float opacity\b/.test(head) && /property float scale_0\b/.test(head) && /property float rot_0\b/.test(head)
}

// ---------- 3MF ----------
export const UNITS_3MF = {
  micron: { short: 'µm', key: 'u_micron' },
  millimeter: { short: 'mm', key: 'u_millimeter' },
  centimeter: { short: 'cm', key: 'u_centimeter' },
  inch: { short: 'in', key: 'u_inch' },
  foot: { short: 'ft', key: 'u_foot' },
  meter: { short: 'm', key: 'u_meter' }
}
const NS = 'http://schemas.microsoft.com/3dmanufacturing/'
const NS_NOTES = {
  [NS + 'core/2015/02']: null,
  [NS + 'material/2015/02']: null,
  [NS + 'production/2015/06']: null, // read: parts in separate model files (see threemf.js)
  [NS + 'slice/2015/07']: 'ext_slice',
  [NS + 'beamlattice/2017/02']: 'ext_beam',
  [NS + 'beamlattice/balls/2020/07']: 'ext_beam_balls',
  'http://schemas.slic3r.org/3mf/2017/06': 'ext_slicer'
}
const KNOWN_NS = /schemas\.bambulab\.com\/package/i // Bambu Studio / Orca Slicer package metadata: part and object names and filament colors are read

/** Reads a 3MF's unit and lists what the viewer cannot draw, so a file is never shown as if it were complete.
 *  Returns { unit: {short, label}, notes: string[], external: boolean } (external: meshes live in separate .model files, read by
 *  threemf.js); throws Error(message) when the archive has no model or is too large to open safely. */
export function inspect3mf(buf, t) {
  const names = []
  let main = null
  let total = 0
  const files = unzipSync(new Uint8Array(buf), {
    filter: (f) => {
      names.push(f.name)
      total += f.originalSize
      if (total > LIMITS.maxTotalBytes) throw new Error(t('threemf_too_large')) // a zip bomb is refused before anything is unpacked
      const isMain = /(^|\/)3dmodel\.model$/i.test(f.name)
      if (isMain && f.originalSize > LIMITS.maxModelBytes) throw new Error(t('threemf_too_large'))
      if (isMain && !main) main = f.name
      return isMain
    }
  })
  if (!main) {
    const alt = names.find((n) => /\.model$/i.test(n) && !/\/Objects\//i.test(n))
    throw new Error(alt ? t('threemf_main_elsewhere', { name: alt }) : t('threemf_no_model'))
  }
  // The head of the main model holds the unit and the namespaces; the rest of a big file is not needed here.
  const xml = new TextDecoder().decode(files[main].subarray(0, 262144))
  const root = xml.slice(0, 8000)
  const u = /<model\b[^>]*\sunit\s*=\s*(["'])([a-z]+)\1/i.exec(root)?.[2].toLowerCase() || 'millimeter'
  const unit = UNITS_3MF[u] ? { short: UNITS_3MF[u].short, label: t(UNITS_3MF[u].key) } : { short: u, label: u }
  const notes = []
  const seen = new Set()
  const prefixes = {}
  for (const m of root.matchAll(/xmlns:([A-Za-z0-9_]+)="([^"]+)"/g)) {
    const uri = m[2]
    prefixes[m[1]] = uri
    if (seen.has(uri)) continue
    seen.add(uri)
    if (uri in NS_NOTES) {
      if (NS_NOTES[uri]) notes.push(t(NS_NOTES[uri]))
    } else if (!KNOWN_NS.test(uri) && !/w3\.org|opcfoundation|openxmlformats/i.test(uri)) {
      notes.push(t('ext_unknown', { uri }))
    }
  }
  const external = hasExternalModels(names, xml)
  // Required extensions are named by prefix ("p"); say which ones the viewer does not handle, by their namespace.
  const req = (/requiredextensions="([^"]*)"/i.exec(root) || [])[1]
  if (req) {
    const unsupported = req
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => prefixes[p] || p)
      .filter((uri) => !(uri in NS_NOTES && NS_NOTES[uri] === null) && !KNOWN_NS.test(uri))
    if (unsupported.length) notes.push(t('ext_required', { list: unsupported.join(', ') }))
  }
  return { unit, notes, external }
}

// ---------- views ----------
export const PRESETS = ['iso', 'front', 'back', 'left', 'right', 'top', 'bottom', 'hero']
const PRESET_DIR = { iso: [0.7, 0.55, 0.9], front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0.0001], bottom: [0, -1, 0.0001], hero: [0.45, 0.16, 1] }
/** Unit direction from the model towards the camera, in view space (+Y is up, front looks along -Z). */
/** How much of the fitting distance a view keeps: the hero shot stands a little closer. */
export const presetScale = (name) => (name === 'hero' ? 0.82 : 1)

export function presetDirection(name) {
  const d = PRESET_DIR[name] || PRESET_DIR.iso
  const l = Math.hypot(...d)
  return d.map((v) => v / l)
}

/** Totals over the parts of a model: triangles, vertices (of meshes and lines), points and B-rep faces (STEP). */
export function summarizeParts(parts) {
  let tris = 0
  let verts = 0
  let pts = 0
  let faces = 0
  for (const p of parts) {
    tris += p.tris || 0
    faces += p.faces || 0
    if (p.kind === 'points') pts += p.verts || 0
    else verts += p.verts || 0
  }
  return { tris, verts, pts, faces }
}

/** How far the camera must be from the center of a sphere of `radius` for all of it to be seen: in the narrower of the vertical and the horizontal field of view
 *  (a tall, narrow view is the narrow one), with a margin. */
export function fitDistance(radius, fovDeg, aspect, margin = 1.08) {
  const v = (fovDeg * Math.PI) / 180
  const h = 2 * Math.atan(Math.tan(v / 2) * Math.max(aspect, 0.05))
  return (radius * margin) / Math.sin(Math.min(v, h) / 2)
}

/** The clipping plane for an axis ('x' | 'y' | 'z', in view space), a position 0..1 across the box and a side.
 *  Points with normal . p + constant < 0 are cut away. Returns { normal, constant }. */
export function clipPlane(axis, t, min, max, flip) {
  const i = { x: 0, y: 1, z: 2 }[axis]
  if (i === undefined) return null
  const pos = min[i] + (max[i] - min[i]) * Math.min(1, Math.max(0, t))
  const n = [0, 0, 0]
  n[i] = flip ? -1 : 1
  return { normal: n, constant: flip ? pos : -pos }
}

/** Distance between two points and the parts along the file's own axes (the same vectors, turned back by the model rotation). */
export function measureInfo(a, b) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  return { distance: Math.hypot(...d), delta: d }
}

/** Target size of a texture under a limit: scaled down by powers of two of the long side, never up. */
export function textureTarget(w, h, max) {
  const m = Math.max(w, h)
  if (!max || m <= max) return { w, h, scaled: false }
  const f = max / m
  return { w: Math.max(1, Math.round(w * f)), h: Math.max(1, Math.round(h * f)), scaled: true }
}

/** Approximate GPU memory of a texture with mipmaps: width x height x 4 bytes x 4/3. */
export function textureBytes(w, h) {
  return Math.round(w * h * 4 * (4 / 3))
}

/** Which view-space axis a file axis ends up on after the "up is" rotation, and whether it points the same way.
 *  up 'y': none; '-y': x stays, y and z reverse; 'z': y -> z (file z becomes view y, file y becomes view -z). */
export function fileAxisToView(axis, up) {
  if (up === 'z') return { x: { axis: 'x', sign: 1 }, y: { axis: 'z', sign: -1 }, z: { axis: 'y', sign: 1 } }[axis] || null
  if (up === '-y') return { x: { axis: 'x', sign: 1 }, y: { axis: 'y', sign: -1 }, z: { axis: 'z', sign: -1 } }[axis] || null
  return { x: { axis: 'x', sign: 1 }, y: { axis: 'y', sign: 1 }, z: { axis: 'z', sign: 1 } }[axis] || null
}

/** Orca hands text files (OBJ, ASCII PLY, ASCII STL, .gltf, ASCII FBX, PCD, XYZ, G-code) to an editor as text, without the file name:
 *  the format is told by the first lines (see formats.js). */
export const sniffTextFormat = sniffText

// ---------- opening files by drop or picker ----------
export const SUPPORTED_EXT = ['glb', 'gltf', 'ply', 'obj', 'stl', '3mf', 'usdz', 'splat', 'spz', 'fbx', 'pcd', 'xyz', 'gcode', 'blend']
/** Above this a dropped file asks first (it may need several GB while decoding); above HARD_MAX it is refused. */
export const GATE_BYTES = 150e6
export const HARD_MAX_BYTES = 1.5e9

export function extOf(name) {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(name || ''))
  return m ? m[1].toLowerCase() : ''
}

/** From a drop or a picker: the first file with a supported extension. `ignored` counts the other files,
 *  `unsupported` lists the names of files that were skipped for their extension. */
export function pickFile(files, supported) {
  const list = Array.from(files || [])
  const ok = list.filter((f) => supported.includes(extOf(f.name)))
  return { file: ok[0] || null, ignored: Math.max(0, list.length - (ok[0] ? 1 : 0)), unsupported: list.filter((f) => !supported.includes(extOf(f.name))).map((f) => f.name) }
}

/** The start file Orca opens for "new 3D viewer" (a tiny text file): first line is the marker. */
export function isStartText(text) {
  return /^\uFEFF?\s*3dview-start\b/.test(String(text).slice(0, 64))
}

/** The start file as Orca hands it over: the marker line, or (a new, still empty file) nothing but blanks while the file type names no model format. */
export function isStartDocument(text, fileType) {
  if (isStartText(text)) return true
  const ext = String(fileType || '').replace(/^\./, '').toLowerCase()
  return String(text).trim() === '' && !['obj', 'gltf', 'xyz', 'gcode', 'ply', 'stl', 'pcd', 'fbx'].includes(ext)
}

/** One line of state that an agent can read with `orca plugin logs`: what is on screen. */
export function stateLine(plugin, info) {
  return `${plugin}-state ${JSON.stringify(info)}`
}

/** The rows of the "Info" list (label, value) from plain numbers; `textures` is `[{ w, h }]`. */
export function statsRows(c) {
  const { t, fmt, fmtMB, fmtLen, tris, verts, pts, fileInfo, unit, size, bounds, textures } = c
  // the order a person asks in: name, how big (extent), how much (triangles, points, parts), then the checks; the file's size and the load time come last
  const rows = fileInfo.name ? [[t('s_name'), fileInfo.name]] : []
  rows.push([t('s_extent'), `${fmtLen(size.x)} × ${fmtLen(size.y)} × ${fmtLen(size.z)} ${unit.short}`])
  if (tris) rows.push([t('s_triangles'), fmt(tris)])
  if (verts && fileInfo.type !== 'stl') rows.push([t('s_vertices'), fmt(verts)])
  if (pts) rows.push([t('s_points'), fmt(pts)])
  if (c.partCount > 1) rows.push([t(fileInfo.type === '3mf' ? 's_objects' : 's_parts'), fmt(c.partCount)])
  rows.push([t('s_height'), `${fmtLen(bounds.min.y)} … ${fmtLen(bounds.max.y)} ${unit.short}`])
  rows.push(...c.checks)
  rows.push([t('s_grid'), `${fmtLen(c.gridStep)} ${unit.short}`])
  rows.push([t('s_unit'), unit.label]) // one level down: the unit is set in the Info tab's own row
  if (textures.length) {
    const img = textures[0]
    rows.push([t('s_texture'), textures.length > 1 ? t('s_texture_n', { n: textures.length }) : img.w ? `${img.w} × ${img.h}` : '1'])
    rows.push([t('s_texmem'), fmtMB(textures.reduce((a, tx) => a + (tx.w ? textureBytes(tx.w, tx.h) : 0), 0))])
  }
  rows.push([t('s_size'), fmtMB(fileInfo.bytes)])
  rows.push([t('s_load'), c.dur(c.ms)])
  return rows
}
