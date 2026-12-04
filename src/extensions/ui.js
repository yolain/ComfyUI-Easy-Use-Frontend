import { api, app, $el, registerExtension } from '@/composable/comfyAPI'
import {$t} from "@/composable/i18n";
import {addCss, addPreconnect} from "@/composable/head";
import {getSetting, setSetting, addSetting} from "@/composable/settings";
import {CUSTOM_LINK_TYPES_COLOR, THEME_COLOR, DARK_THEME_CLASS} from "@/constants";
import obsidian from "@/constants/theme/obsidian";
import obsidian_dark from "@/constants/theme/obsidianDark";
import milk_white from "@/constants/theme/milkWhite";
import settings from "@/constants/settings";
import sleep from "@/composable/sleep";
import {normalize, compareVersion} from "@/composable/util.js";
import {toast} from "@/components/toast.js";
import {useNodesStore} from "@/stores/nodes.js";
import {drawSlot, strokeShape} from "@/composable/canvas.js";
import {renderPreview} from "@/composable/widgets/imagePreviewWidget.js";
import {Rectangle} from "@/composable/infrastructure/Rectangle.js";

/* Define Variable */
let nodesStore = null
const workflowSvg = new Image();
workflowSvg.src =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16'%3E%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 16 16'%3E%3Cpath stroke='white' stroke-linecap='round' stroke-width='1.3' d='M9.18613 3.09999H6.81377M9.18613 12.9H7.55288c-3.08678 0-5.35171-2.99581-4.60305-6.08843l.3054-1.26158M14.7486 2.1721l-.5931 2.45c-.132.54533-.6065.92789-1.1508.92789h-2.2993c-.77173 0-1.33797-.74895-1.1508-1.5221l.5931-2.45c.132-.54533.6065-.9279 1.1508-.9279h2.2993c.7717 0 1.3379.74896 1.1508 1.52211Zm-8.3033 0-.59309 2.45c-.13201.54533-.60646.92789-1.15076.92789H2.4021c-.7717 0-1.33793-.74895-1.15077-1.5221l.59309-2.45c.13201-.54533.60647-.9279 1.15077-.9279h2.29935c.77169 0 1.33792.74896 1.15076 1.52211Zm8.3033 9.8-.5931 2.45c-.132.5453-.6065.9279-1.1508.9279h-2.2993c-.77173 0-1.33797-.749-1.1508-1.5221l.5931-2.45c.132-.5453.6065-.9279 1.1508-.9279h2.2993c.7717 0 1.3379.7489 1.1508 1.5221Z'/%3E%3C/svg%3E %3C/svg%3E";
const custom_themes = ["custom_obsidian", "custom_obsidian_dark", "custom_milk_white", 'obsidian_dark', 'obsidian', 'milk_white']
const NODE_CUSTOM_COLORS = {
    "easy positive": "green",
    "easy negative": "red",
    "easy promptList": "cyan",
    "easy promptLine": "cyan",
    "easy promptConcat": "cyan",
    "easy promptReplace": "cyan",
    "easy forLoopStart": "blue",
    "easy forLoopEnd": "blue",
    "easy whileLoopStart": "blue",
    "easy whileLoopEnd": "blue",
    "easy loadImagesForLoop": "blue",
}
let NODE_COLOR_THEMES = LGraphCanvas.node_colors
let control_mode = null
let color_palette = null
let monitor = null
let prefix = '👽 '
let tmp_area = new Rectangle();


/* add settings */
for(let i in settings) {
    addSetting(settings[i])
}

const EASYUSE_PALETTES = Object.fromEntries([obsidian, obsidian_dark, milk_white].map(t => [t.ColorPalette.id, t.ColorPalette]))
const CUSTOM_PALETTES_ID = 'Comfy.CustomColorPalettes'
const PALETTE_SETTING_ID = 'EasyUse.Theme.ColorPalette'
const NO_PALETTE = 'None'

addSetting({
    id: PALETTE_SETTING_ID,
    name: 'EasyUse color palette',
    tooltip: 'Switches to the chosen EasyUse palette. On ComfyUI frontends that cannot list extension themes, it is also added to your color palettes. Reload to apply the EasyUse node styling.',
    type: 'combo',
    options: [NO_PALETTE, ...Object.keys(EASYUSE_PALETTES)],
    defaultValue: NO_PALETTE,
    onChange: (value, oldValue) => {
        if (oldValue === undefined || !EASYUSE_PALETTES[value]) return
        return selectEasyUsePalette(value)
    }
})

function storedCustomPalettes() {
    return {...(getSetting(CUSTOM_PALETTES_ID) || {})}
}

async function selectEasyUsePalette(id) {
    const palette = EASYUSE_PALETTES[id]
    const stored = storedCustomPalettes()[id]
    const colorPaletteService = app.extensionManager?.colorPalette
    if (!stored && colorPaletteService?.addCustomColorPalette) await colorPaletteService.addCustomColorPalette(palette)
    else if (!stored || (stored.version || 0) < palette.version) await setSetting(CUSTOM_PALETTES_ID, {...storedCustomPalettes(), [id]: palette})
    await setSetting('Comfy.ColorPalette', id)
}

function removeUnusedEasyUsePalettes(activeId) {
    const palettes = storedCustomPalettes()
    let changed = false
    for (const [id, palette] of Object.entries(EASYUSE_PALETTES)) {
        const stored = palettes[id]
        if (!stored || stored.name !== palette.name) continue
        if (id !== activeId) delete palettes[id]
        else if ((stored.version || 0) < palette.version) palettes[id] = palette
        else continue
        changed = true
    }
    if (changed) setSetting(CUSTOM_PALETTES_ID, palettes)
    if (EASYUSE_PALETTES[getSetting(PALETTE_SETTING_ID)] && getSetting(PALETTE_SETTING_ID) !== activeId) setSetting(PALETTE_SETTING_ID, NO_PALETTE)
}

import {useChainCallback, useTryCatchCallback} from "@/composable/utils/useChainCallback.js";
/* Register Extension */
let OriginDrawNodeWidgets = null;
registerExtension({
    name: 'Comfy.EasyUse.UI',
    themes: Object.values(EASYUSE_PALETTES).map(preset => ({preset})),
    init() {
        const current_id = 'Comfy.ColorPalette'
        const current_storge_key = 'Comfy.Settings.Comfy.ColorPalette'
        if (!color_palette) color_palette = getSetting(current_id, current_storge_key) || 'dark'
        removeUnusedEasyUsePalettes(color_palette)
        // When color palette is obsidian or obsidian_dark or milk_white
        if (custom_themes.includes(color_palette)) {
            document.body.classList += ' comfyui-easyuse'
            addPreconnect("https://fonts.googleapis.com", true)
            addCss("https://fonts.googleapis.com/css2?family=Inter:wght@100;200;300;400;500;600;700&amp;family=JetBrains+Mono&amp;display=swap", false)
            switch (color_palette) {
                case 'obsidian':
                case 'obsidian_dark':
                case 'custom_obsidian':
                case 'custom_obsidian_dark':
                case 'dark':
                    LGraphCanvas.node_colors = obsidian.NODE_COLORS
                    break
                case 'custom_milk_white':
                case 'milk_white':
                case 'light':
                    LGraphCanvas.node_colors = milk_white.NODE_COLORS
                    break
            }
            NODE_COLOR_THEMES = LGraphCanvas.node_colors
            LiteGraph.NODE_TEXT_SIZE = 13
            LGraphCanvas.prototype.drawNodeShape = useTryCatchCallback(LGraphCanvas.prototype.drawNodeShape, drawNodeShape)
        }else{
            document.body.classList.remove('comfyui-easyuse')
        }
        // OriginDrawNodeWidgets = LGraphCanvas.prototype.drawNodeWidgets
        // LGraphCanvas.prototype.drawNodeWidgets = useTryCatchCallback(OriginDrawNodeWidgets, drawNodeWidgets)
        LGraphCanvas.onMenuNodeMode = useTryCatchCallback(LGraphCanvas.onMenuNodeMode, onMenuNodeMode)
        LGraphCanvas.onMenuNodeColors = useTryCatchCallback(LGraphCanvas.onMenuNodeColors, onMenuNodeColors)
        LGraphCanvas.onShowPropertyEditor = useTryCatchCallback(LGraphCanvas.onShowPropertyEditor, onShowPropertyEditor)
    },

    async setup() {
        Object.assign(app.canvas.default_connection_color_byType, CUSTOM_LINK_TYPES_COLOR);
        Object.assign(LGraphCanvas.link_type_colors, CUSTOM_LINK_TYPES_COLOR);
        // ColorPalette Change Watcher
        if(color_palette == 'custom_milk_white') document.body.classList.remove(DARK_THEME_CLASS)
        app.ui.settings.addEventListener('Comfy.ColorPalette.change', async ({detail})=>{
            // Change Theme
            if(detail?.value && detail?.oldValue){
                await sleep(1)
                Object.assign(app.canvas.default_connection_color_byType, CUSTOM_LINK_TYPES_COLOR);
                Object.assign(LGraphCanvas.link_type_colors, CUSTOM_LINK_TYPES_COLOR);
            }
            if(detail.value == 'custom_milk_white') document.body.classList.remove(DARK_THEME_CLASS)
        })
        // crytools monitor
        setTimeout(_=> setCrystoolsUI(getSetting('Comfy.UseNewMenu') || 'Disabled'),1)
        const changeNewMenuPosition = app.ui.settings.settingsLookup?.['Comfy.UseNewMenu']
        if(changeNewMenuPosition) changeNewMenuPosition.onChange = v => setCrystoolsUI(v)
        // toast
        api.addEventListener("easyuse-toast",event=>{
            const content = event.detail.content
            const type = event.detail.type
            const duration = event.detail.duration
            if(!type){
                toast.info(content, duration)
            }
            else{
                toast.show({
                    id: `toast-${type}`,
                    icon:toast[type+"_icon"],
                    content: `${content}`,
                    duration: duration || 3000,
                })
            }
        })
    },

    async nodeCreated(node) {
        // Add Custom Color For Nodes When Node Created
        if (NODE_CUSTOM_COLORS.hasOwnProperty(node.comfyClass)) {
            const colorKey = NODE_CUSTOM_COLORS[node.comfyClass]
            const theme = NODE_COLOR_THEMES[colorKey];
            if (!theme) return;
            if (!node.bgcolor && theme.bgcolor) node.bgcolor = theme.bgcolor;
            if (!node.color && theme.color) node.color = theme.color;
        }
    }
})


/* Functions */
function getColorBrightness(r, g, b) {
    return 0.299 * r + 0.587 * g + 0.114 * b;
}
function isColorDarkOrLight(hex) {
    let sanitizedHex = hex.replace("#", "");
    // 解析红、绿、蓝值
    let r = parseInt(sanitizedHex.substring(0, 2), 16);
    let g = parseInt(sanitizedHex.substring(2, 4), 16);
    let b = parseInt(sanitizedHex.substring(4, 6), 16);
    const brightness = getColorBrightness(r, g, b);
    return brightness > 127.5 ? 'light' : 'dark';
}
function updateControlWidgetLabel(widget, controlValueRunBefore = false) {
    let replacement = "after";
    let find = "before";
    if (controlValueRunBefore) [find, replacement] = [replacement, find]
    widget.label = (widget.label ?? widget.name).replace(find, replacement);
    widget.name = widget.label;
}

function drawNodeShape(node, ctx, size, fgcolor, bgcolor, selected) {
    //bg rect
    ctx.strokeStyle = fgcolor;
    ctx.fillStyle = bgcolor;

    const title_height = LiteGraph.NODE_TITLE_HEIGHT;
    const {low_quality} = this

    //render node area depending on shape
    const {collapsed} = node.flags;
    const shape = node.renderingShape;
    const {title_mode} = node.constructor;

    const  render_title =  
        title_mode == LiteGraph.TRANSPARENT_TITLE 
        || title_mode == LiteGraph.NO_TITLE 
            ? false 
            : true;

    const area = tmp_area
    area.set(node.boundingRect)
    area[0] -= node.pos[0]
    area[1] -= node.pos[1]

    let old_alpha = ctx.globalAlpha;

    ctx.lineWidth = 1;
    ctx.beginPath();
    if (shape == LiteGraph.BOX_SHAPE || low_quality) {
        ctx.fillRect(area[0], area[1], area[2], area[3]);
    } else if (
        shape == LiteGraph.ROUND_SHAPE ||
        shape == LiteGraph.CARD_SHAPE
    ) {
        ctx.roundRect(
            area[0],
            area[1],
            area[2],
            area[3],
            shape == LiteGraph.CARD_SHAPE ? [this.round_radius, this.round_radius, 0, 0] : [this.round_radius]
        );
    } else if (shape == LiteGraph.CIRCLE_SHAPE) {
        ctx.arc(
            size[0] * 0.5,
            size[1] * 0.5,
            size[0] * 0.5,
            0,
            Math.PI * 2
        );
    }
    ctx.strokeStyle = LiteGraph.WIDGET_OUTLINE_COLOR;
    ctx.stroke();
    ctx.strokeStyle = fgcolor;
    ctx.fill();

    if (node.has_errors && !LiteGraph.use_legacy_node_error_indicator) {
        strokeShape(ctx, area, {
            shape,
            title_mode,
            title_height,
            padding: 12,
            color: LiteGraph.NODE_ERROR_COLOUR,
            collapsed,
            thickness: 10,
        })
    }

    //separator
    if (!collapsed && render_title) {
        ctx.shadowColor = "transparent";
        ctx.fillStyle = "rgba(0,0,0,0.2)";
        ctx.fillRect(0, -1, area[2], 2);
    }

    ctx.shadowColor = "transparent";

    if (node.onDrawBackground) {
        node.onDrawBackground(ctx, this, this.canvas, this.graph_mouse);
    }

    //title bg (remember, it is rendered ABOVE the node)
    if (render_title || title_mode == LiteGraph.TRANSPARENT_TITLE) {
        const nodeColorIsDark = isColorDarkOrLight(node?.color || '#ffffff') == 'dark'

        node.drawTitleBarBackground(ctx, {
            scale: this.ds.scale,
            low_quality,
        })
        
        let colState = false;
        if (LiteGraph.node_box_coloured_by_mode) {
            if (LiteGraph.NODE_MODES_COLORS[node.mode]) {
                colState = LiteGraph.NODE_MODES_COLORS[node.mode];
            }
        }
        if (LiteGraph.node_box_coloured_when_on) {
            colState = node.action_triggered ? "#FFF" : (node.execute_triggered ? "#AAA" : colState);
        }
        
        //title box
        let box_size = 10;
        if (node.onDrawTitleBox) {
            node.onDrawTitleBox(ctx, title_height, size, this.ds.scale);
            
        } else if (
            [LiteGraph.ROUND_SHAPE, LiteGraph.CIRCLE_SHAPE,  LiteGraph.CARD_SHAPE].includes(shape)
        ) {
            if (low_quality) {
                ctx.fillStyle = 'black';
                ctx.beginPath();
                ctx.arc(
                    title_height * 0.5,
                    title_height * -0.5,
                    box_size * 0.5 + 1,
                    0,
                    Math.PI * 2
                );
                ctx.fill();
            }

            // BOX_TITLE_ICON
            if(node.subgraph && !node.skip_subgraph_button){
                ctx.save()
                ctx.fillStyle = '#3b82f6'
                ctx.beginPath()
                ctx.roundRect(6, -24.5, 22, 20, 5)
                ctx.fill()
                if (!low_quality) {
                ctx.translate(25, 23)
                ctx.scale(-1.5, 1.5)
                ctx.drawImage(workflowSvg, 0, -title_height, box_size, box_size)}
                ctx.restore()
            }
            else{
                const selected_color = nodeColorIsDark ? '#ffffff' : LiteGraph.NODE_SELECTED_TITLE_COLOR
                const default_color = nodeColorIsDark ? '#eeeeee' : (node.boxcolor || colState || LiteGraph.NODE_DEFAULT_BOXCOLOR)
                ctx.fillStyle = selected ? selected_color : default_color;
                ctx.beginPath();
                ctx.fillRect(10, 0 - box_size * 1.05 - 1, box_size * 1.1, box_size * 0.125);
                ctx.fillRect(10, 0 - box_size * 1.45 - 1, box_size * 1.1, box_size * 0.125);
                ctx.fillRect(10, 0 - box_size * 1.85 - 1, box_size * 1.1, box_size * 0.125);
            }
        } else {
            if (low_quality) {
                ctx.fillStyle = "black";
                ctx.fillRect(
                    (title_height - box_size) * 0.5 - 1,
                    (title_height + box_size) * -0.5 - 1,
                    box_size + 2,
                    box_size + 2
                );
            }
            ctx.fillStyle = node.renderingBoxColor;
            ctx.fillRect(
                (title_height - box_size) * 0.5,
                (title_height + box_size) * -0.5,
                box_size,
                box_size
            );
        }
        
        ctx.globalAlpha = old_alpha;

        //title text
        if (node.onDrawTitleText) {
            node.onDrawTitleText(
                ctx,
                title_height,
                size,
                this.ds.scale,
                this.title_text_font,
                selected
            );
        }
        if (!low_quality) {
            ctx.font = this.title_text_font;
            const rawTitle = node.getTitle() ?? `❌ ${node.type}`
            const title = String(rawTitle) + (node.pinned ? "📌" : "")
            if (title) {
                if (selected) {
                    ctx.fillStyle = nodeColorIsDark ? '#ffffff' : LiteGraph.NODE_SELECTED_TITLE_COLOR;
                } else {
                    ctx.fillStyle = nodeColorIsDark ? '#ffffff' : node.constructor.title_text_color || this.node_title_color;
                }
                if (node.flags.collapsed) {
                    ctx.textAlign = "left";
                    let measure = ctx.measureText(title);
                    ctx.fillText(
                        title.substr(0, 20), //avoid urls too long
                        title_height,// + measure.width * 0.5,
                        LiteGraph.NODE_TITLE_TEXT_Y - title_height
                    );
                    ctx.textAlign = "left";
                } else {
                    ctx.textAlign = "left";
                    ctx.fillText(
                        title,
                        title_height,
                        LiteGraph.NODE_TITLE_TEXT_Y - title_height
                    );
                }
            }
        }

        //subgraph box
        // if (!collapsed && node.subgraph && !node.skip_subgraph_button) {
        //     let w = LiteGraph.NODE_TITLE_HEIGHT;
        //     let x = node.size[0] - w;
        //     let over = LiteGraph.isInsideRectangle(this.graph_mouse[0] - node.pos[0], this.graph_mouse[1] - node.pos[1], x + 2, -w + 2, w - 4, w - 4);
        //     ctx.fillStyle = over ? "#888" : "#555";
        //     if (shape == LiteGraph.BOX_SHAPE || low_quality)
        //         ctx.fillRect(x + 2, -w + 2, w - 4, w - 4);
        //     else {
        //         ctx.beginPath();
        //         ctx.roundRect(x + 2, -w + 2, w - 4, w - 4, [4]);
        //         ctx.fill();
        //     }
        //     ctx.fillStyle = "#333";
        //     ctx.beginPath();
        //     ctx.moveTo(x + w * 0.2, -w * 0.6);
        //     ctx.lineTo(x + w * 0.8, -w * 0.6);
        //     ctx.lineTo(x + w * 0.5, -w * 0.3);
        //     ctx.fill();
        // }

        //custom title render
        node.onDrawTitle?.(ctx);
    }

    // Draw stroke styles
    if(node?.strokeStyles){
        for (const getStyle of Object.values(node.strokeStyles)) {
            const strokeStyle = getStyle.call(node)
            if (strokeStyle) {
                strokeShape(ctx, area, {
                    shape,
                    title_height,
                    title_mode,
                    collapsed,
                    ...strokeStyle,
                })
            }
        }
        node?.drawProgressBar(ctx)
    }
    else{
        // render selection marker
        if (selected) {
            node.onBounding?.(area);

            if (title_mode == LiteGraph.TRANSPARENT_TITLE) {
                area[1] -= title_height;
                area[3] += title_height;
            }
            ctx.lineWidth = 2;
            ctx.globalAlpha = 0.8;
            ctx.beginPath();
            // let out_a = -6,out_b = 12,scale = 2
            let out_a = 0, out_b = 0, scale = 1
            if (shape == LiteGraph.BOX_SHAPE) {
                ctx.rect(
                    out_a + area[0],
                    out_a + area[1],
                    out_b + area[2],
                    out_b + area[3]
                );
            } else if (
                shape == LiteGraph.ROUND_SHAPE ||
                (shape == LiteGraph.CARD_SHAPE && node.flags.collapsed)
            ) {
                ctx.roundRect(
                    out_a + area[0],
                    out_a + area[1],
                    out_b + area[2],
                    out_b + area[3],
                    [this.round_radius * scale]
                );
            } else if (shape == LiteGraph.CARD_SHAPE) {
                ctx.roundRect(
                    out_a + area[0],
                    out_a + area[1],
                    out_b + area[2],
                    out_b + area[3],
                    [this.round_radius * scale, scale, this.round_radius * scale, scale]
                );
            } else if (shape == LiteGraph.CIRCLE_SHAPE) {
                ctx.arc(
                    size[0] * 0.5,
                    size[1] * 0.5,
                    size[0] * 0.5 + 6,
                    0,
                    Math.PI * 2
                );
            }
            ctx.strokeStyle = LiteGraph.NODE_BOX_OUTLINE_COLOR;
            ctx.stroke();
            ctx.strokeStyle = fgcolor;
            ctx.globalAlpha = 1;
        }
    }

    node.drawProgressBar?.(ctx)

    // these counter helps in conditioning drawing based on if the node has been executed or an action occurred
    if (node.execute_triggered > 0) node.execute_triggered--;
    if (node.action_triggered > 0) node.action_triggered--;

}

import {toConcreteWidget} from "@/composable/widgets/widgetMap.js";
function drawNodeWidgets(node, posY, ctx) {
    if (!node.widgets) return;
    // 默认主题下，非EasyUse、FastUse节点执行官方绘制
    const hasHiddenWidgets = node.widgets.some(w=> ['easyHidden','fastHidden'].includes(w.type))
    const isEasyUseTheme = custom_themes.includes(color_palette)
    if(!hasHiddenWidgets && !isEasyUseTheme){
        OriginDrawNodeWidgets ? OriginDrawNodeWidgets?.apply(this, arguments) : undefined;
        return
    }

    let lowQuality = this.low_quality || false;
    let editorAlpha = this.editor_alpha || 1.0;

    const nodeWidth = node.size[0]
    const { widgets } = node
    const H = LiteGraph.NODE_WIDGET_HEIGHT
    const showText = !lowQuality
    ctx.save()
    ctx.globalAlpha = editorAlpha

    for (const widget of widgets) {
        if (!node.isWidgetVisible(widget)) continue

        const { y } = widget
        const outlineColour = widget.advanced ? LiteGraph.WIDGET_ADVANCED_OUTLINE_COLOR : LiteGraph.WIDGET_OUTLINE_COLOR

        widget.last_y = y
        // Disable widget if it is disabled or if the value is passed from socket connection.
        widget.computedDisabled = widget.disabled || node.getSlotFromWidget(widget)?.link != null

        ctx.strokeStyle = outlineColour
        ctx.fillStyle = "#222"
        ctx.textAlign = "left"
        if (widget.computedDisabled) ctx.globalAlpha *= 0.5
        const width = widget.width || nodeWidth

        if (typeof widget.draw === "function") {
            widget.draw(ctx, node, width, y, H, lowQuality)
        }
        // else if (widget.name == '$$canvas-image-preview'){
        //     const widget_id = widget.name.includes(':') ? parseInt(widget.name.split(':')[0]) : 0
        //     const draw = (
        //         ctx,
        //         node,
        //         widget_width,
        //         y
        //     ) => {
        //         renderPreview(ctx, node, y, widget_id)
        //     }
        //     widget.draw = draw
        // }
        else {
            toConcreteWidget(widget, node, false)?.drawWidget(ctx, { width, showText, isEasyUseTheme })
        }
        ctx.globalAlpha = editorAlpha
    }
    ctx.restore()
}

function onMenuNodeMode(value, options, e, menu, node) {
    new LiteGraph.ContextMenu(
        LiteGraph.NODE_MODES,
        { event: e, callback: inner_clicked, parentMenu: menu, node: node }
    );

    function inner_clicked(v) {
        if (!node) {
            return;
        }
        var kV = Object.values(LiteGraph.NODE_MODES).indexOf(v);
        var fApplyMultiNode = function(node){
            if (kV>=0 && LiteGraph.NODE_MODES[kV])
                node.changeMode(kV);
            else{
                console.warn("unexpected mode: "+v);
                node.changeMode(LiteGraph.ALWAYS);
            }
            // Update Nodes Store
            if(!nodesStore) nodesStore = useNodesStore()
            nodesStore.update()
        }

        var graphcanvas = LGraphCanvas.active_canvas;
        if (!graphcanvas.selected_nodes || Object.keys(graphcanvas.selected_nodes).length <= 1){
            fApplyMultiNode(node);
        }else{
            for (var i in graphcanvas.selected_nodes) {
                fApplyMultiNode(graphcanvas.selected_nodes[i]);
            }
        }
    }

    return false;
}
function onMenuNodeColors(value, options, e, menu, node) {
    if (!node) {
        throw "no node for color";
    }

    var values = [];
    values.push({
        value: null,
        content:
            "<span style='display: block; padding-left: 4px;'>No color</span>"
    });

    for (var i in LGraphCanvas.node_colors) {
        var color = LGraphCanvas.node_colors[i];
        var value = {
            value: i,
            content:
                "<span style='display: block; color: #999; padding-left: 4px; border-left: 8px solid " +
                color.color +
                "; background-color:" +
                color.bgcolor +
                "'>" +
                i +
                "</span>"
        };
        values.push(value);
    }
    new LiteGraph.ContextMenu(values, {
        event: e,
        callback: inner_clicked,
        parentMenu: menu,
        node: node
    });

    function inner_clicked(v) {
        if (!node) {
            return;
        }

        var color = v.value ? LGraphCanvas.node_colors[v.value] : null;

        var fApplyColor = function(node){
            if (color) {
                if (node.constructor === LiteGraph.LGraphGroup) {
                    node.color = color.groupcolor;
                } else {
                    node.color = color.color;
                    node.bgcolor = color.bgcolor;
                }
            } else {
                delete node.color;
                delete node.bgcolor;
            }
            // Update Nodes Store
            if(!nodesStore) nodesStore = useNodesStore()
            nodesStore.update()
        }

        var graphcanvas = LGraphCanvas.active_canvas;
        if (!graphcanvas.selected_nodes || Object.keys(graphcanvas.selected_nodes).length <= 1){
            fApplyColor(node);
        }else{
            for (var i in graphcanvas.selected_nodes) {
                fApplyColor(graphcanvas.selected_nodes[i]);
            }
        }
        node.setDirtyCanvas(true, true);
    }
    return false;
}
function onShowPropertyEditor(item, options, e, menu, node) {
    var input_html = "";
    var property = item.property || "title";
    var value = node[property];

    // TODO refactor :: use createDialog ?
    var dialog = document.createElement("div");
    dialog.is_modified = false;
    dialog.className = "graphdialog";
    dialog.innerHTML =
        "<span class='name'></span><input autofocus type='text' class='value'/><button>OK</button>";
    dialog.close = function () {
        if (dialog.parentNode) {
            dialog.parentNode.removeChild(dialog);
        }
    };
    var title = dialog.querySelector(".name");
    title.innerText = property;
    var input = dialog.querySelector(".value");
    if (input) {
        input.value = value;
        input.addEventListener("blur", function (e) {
            this.focus();
        });
        input.addEventListener("keydown", function (e) {
            dialog.is_modified = true;
            if (e.keyCode == 27) {
                //ESC
                dialog.close();
            } else if (e.keyCode == 13) {
                inner(); // save
            } else if (e.keyCode != 13 && e.target.localName != "textarea") {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
        });
    }

    var graphcanvas = LGraphCanvas.active_canvas;
    var canvas = graphcanvas.canvas;

    var rect = canvas.getBoundingClientRect();
    var offsetx = -20;
    var offsety = -20;
    if (rect) {
        offsetx -= rect.left;
        offsety -= rect.top;
    }

    if (event) {
        dialog.style.left = event.clientX + offsetx + "px";
        dialog.style.top = event.clientY + offsety + "px";
    } else {
        dialog.style.left = canvas.width * 0.5 + offsetx + "px";
        dialog.style.top = canvas.height * 0.5 + offsety + "px";
    }

    var button = dialog.querySelector("button");
    button.addEventListener("click", inner);
    canvas.parentNode.appendChild(dialog);

    if (input) input.focus();

    var dialogCloseTimer = null;
    dialog.addEventListener("mouseleave", function (e) {
        if (LiteGraph.dialog_close_on_mouse_leave)
            if (!dialog.is_modified && LiteGraph.dialog_close_on_mouse_leave)
                dialogCloseTimer = setTimeout(dialog.close, LiteGraph.dialog_close_on_mouse_leave_delay); //dialog.close();
    });
    dialog.addEventListener("mouseenter", function (e) {
        if (LiteGraph.dialog_close_on_mouse_leave)
            if (dialogCloseTimer) clearTimeout(dialogCloseTimer);
    });

    function inner() {
        if (input) setValue(input.value);
    }

    function setValue(value) {
        if (item.type == "Number") {
            value = Number(value);
        } else if (item.type == "Boolean") {
            value = Boolean(value);
        }
        node[property] = value;
        if (dialog.parentNode) {
            dialog.parentNode.removeChild(dialog);
        }
        node.setDirtyCanvas(true, true);
        // Update Nodes Store
        if(!nodesStore) nodesStore = useNodesStore()
        nodesStore.update()
    }
}

function processKey(e) {
    if (e.type == 'keydown' && !e.repeat) {
        if ((e.key === 'm' || e.key === 'b') && e.ctrlKey) {
            // Update Nodes Store
            if(!nodesStore) nodesStore = useNodesStore()
            nodesStore.update()
        }
    }
}


const loadColorPalette = async (colorPalette) => {
    if (colorPalette.colors) {
        if (colorPalette.colors.node_slot) {
            Object.assign(app.canvas.default_connection_color_byType, colorPalette.colors.node_slot);
            Object.assign(LGraphCanvas.link_type_colors, colorPalette.colors.node_slot);
        }
        if (colorPalette.colors.litegraph_base) {
            app.canvas.node_title_color = colorPalette.colors.litegraph_base.NODE_TITLE_COLOR;
            app.canvas.default_link_color = colorPalette.colors.litegraph_base.LINK_COLOR;
            for (const key in colorPalette.colors.litegraph_base) {
                if (colorPalette.colors.litegraph_base.hasOwnProperty(key) && LiteGraph.hasOwnProperty(key)) {
                    LiteGraph[key] = colorPalette.colors.litegraph_base[key];
                }
            }
        }
        app.canvas.draw(true, true);
    }
};
// crystools monitor
const setCrystoolsUI = (position) =>{
    const crystools = document.getElementById('crystools-root')?.children || null
    const workflowTabsPosition = getSetting('Comfy.Workflow.WorkflowTabsPosition', null , '')
    if(crystools?.length>0 && workflowTabsPosition){
        if(!monitor) monitor = document.getElementById('MonitorUI')
        if(position == 'Disabled'){
            let root_div = document.getElementById('crystools-root')
            root_div.appendChild(monitor)
        }
        else {
            let root_div = document.getElementById('crystools-root-easyuse')
            if(!root_div) {
                const menu_right = document.getElementsByClassName('comfyui-menu-right')
                if(menu_right.length>0) menu_right[0].before($el('div',{id:'crystools-root-easyuse'},monitor))
            }
            else root_div.appendChild(monitor)
        }
    }
}