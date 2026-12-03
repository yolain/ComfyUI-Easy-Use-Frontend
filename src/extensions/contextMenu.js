import {app} from "@/composable/comfyAPI";
import {reboot, cleanVRAM} from "@/composable/easyuseAPI.js";
import {$t} from "@/composable/i18n.js";
import {isLocalNetwork, normalize} from "@/composable/util.js";
import {COMFYUI_NODE_BASIC_CATEGORY, NODES_MAP_ID} from "@/constants";
import {getSetting} from "@/composable/settings.js";

/* Register Extension */
app.registerExtension({
    name: 'Comfy.EasyUse.ContextMenu',
    async setup() {
        LGraphCanvas.onMenuAdd = onMenuAdd;
    },
    getCanvasMenuItems() {
        if (getSetting('EasyUse.ContextMenu.QuickOptions', null, 'At the end') === 'Disable') return []
        const items = [null]
        if (isLocalNetwork(window.location.host)) {
            items.push({
                content: $t('Reboot ComfyUI'),
                callback: _ => reboot()
            })
        }
        const vram_extra = getSetting('EasyUse.Hotkeys.cleanVRAMUsed',null, true) ? '('+normalize('Shift+r')+')' : ''
        items.push({
            content: `${$t('Cleanup Of VRAM Usage')} ${vram_extra}`,
            callback: _ => cleanVRAM()
        })
        const sitemap_extra = getSetting('EasyUse.Hotkeys.toggleNodesMap',null, true) ? '('+normalize('Shift+m')+')' : ''
        items.push({
            content: `${$t('Nodes Map')} ${sitemap_extra}`,
            callback: _ => {
                const sidebarTab = app.extensionManager?.sidebarTab || app.extensionManager
                const activeSidebarTab = app.extensionManager.sidebarTab?.activeSidebarTabId || app.extensionManager?.activeSidebarTab
                if(activeSidebarTab == NODES_MAP_ID) sidebarTab.activeSidebarTabId = null
                else sidebarTab.activeSidebarTabId = NODES_MAP_ID
            }
        })
        return items
    }
})


/* Functions */
const categoryHeader = content => ({content, disabled:true, className:'litemenu-title'})
function serializeParentNodeMenu(context_menus){
    let basic_menus = []
    let others_menus = []
    context_menus.forEach(menu=>{
        if(menu?.value && COMFYUI_NODE_BASIC_CATEGORY.includes(menu.value.split('/')[0])) basic_menus.push(menu)
        else others_menus.push(menu)
    })
    return [categoryHeader($t('ComfyUI Basic')),...basic_menus,categoryHeader($t('Others A~Z')),...others_menus.sort((a,b)=>a.content.localeCompare(b.content))]
}


// MenuAdd
function onMenuAdd(node, options, e, prev_menu, callback) {
    var canvas = LGraphCanvas.active_canvas;
    var ref_window = canvas.getCanvasWindow();
    var graph = canvas.graph;
    if (!graph)
        return;
    function inner_onMenuAdded(base_category ,prev_menu){
        var categories  = LiteGraph.getNodeTypesCategories(canvas.filter || graph.filter).filter(function(category){return category.startsWith(base_category)});
        var entries = [];

        categories.map(function(category){
            if (!category) return;

            var base_category_regex = new RegExp('^(' + base_category + ')');
            var category_name = category.replace(base_category_regex,"").split('/')[0];
            var category_path = base_category  === '' ? category_name + '/' : base_category + category_name + '/';

            var name = category_name;
            if(name.indexOf("::") != -1) //in case it has a namespace like "shader::math/rand" it hides the namespace
                name = name.split("::")[1];

            var index = entries.findIndex(function(entry){return entry.value === category_path});
            if (index === -1) {
                entries.push({ value: category_path, content: name, has_submenu: true, callback : function(value, event, mouseEvent, contextMenu){
                        inner_onMenuAdded(value.value, contextMenu)
                    }});
            }

        });

        var nodes = LiteGraph.getNodeTypesInCategory(base_category.slice(0, -1), canvas.filter || graph.filter );
        nodes.map(function(node){

            if (node.skip_list)
                return;

            var entry = { value: node.type, content: node.title, has_submenu: false , callback : function(value, event, mouseEvent, contextMenu){
                    var first_event = contextMenu.getFirstEvent();
                    canvas.graph.beforeChange();
                    var node = LiteGraph.createNode(value.value);
                    if (node) {
                        node.pos = canvas.convertEventToCanvasOffset(first_event);
                        canvas.graph.add(node);
                    }
                    if(callback)
                        callback(node);
                    canvas.graph.afterChange();
                }
            }

            entries.push(entry);

        });
        // change sort order of parent context menu
        const enabled = getSetting('EasyUse.ContextMenu.NodesSort',null, true);
        if(base_category === '' && enabled) entries = serializeParentNodeMenu(entries)
        new LiteGraph.ContextMenu( entries, { event: e, parentMenu: prev_menu }, ref_window );
    }
    inner_onMenuAdded('',prev_menu);
    return false;
}
