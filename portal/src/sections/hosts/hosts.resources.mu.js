import { HostRowViewModel, HostsPageViewModel } from "./hosts-page-view-model.js";
import { DataTemplate, Dock, DockPanel, Orientation, StackPanel, TextBlock, TextWrapping } from "@pragmatic-tech-ai/mural/basic";
import { Button, ButtonVariant } from "@pragmatic-tech-ai/mural/framework/buttons/button.js";
import { DataGridTemplateColumn, DataGridTextColumn } from "@pragmatic-tech-ai/mural/framework/data-grid/data-grid-column.js";
import { DataGrid } from "@pragmatic-tech-ai/mural/framework/data-grid/data-grid.js";
import { ScrollViewer } from "@pragmatic-tech-ai/mural/framework/surfaces/scroll-viewer.js";
import { DataContextBinding, DynamicResource, HorizontalAlignment, ResourceDictionary, Thickness, ToVisibility, VerticalAlignment } from "@pragmatic-tech-ai/mural/runtime";


const _gate_HostsResources = Symbol("HostsResources.ctor");
export class HostsResources extends ResourceDictionary {
    constructor(_g) {
        super();
        if (_g !== _gate_HostsResources) {
            throw new Error("HostsResources is private — use HostsResources.Clone()");
        }
    }
    static Clone() {
        const t = new HostsResources(_gate_HostsResources);
        const _tmpl0 = new DataTemplate((_data) => {
            const _dockPanel1 = new DockPanel();
            _dockPanel1.set_property_value(DockPanel.MarginKey, new Thickness(24, 20, 24, 20));
            const _dockPanel2 = new DockPanel();
            _dockPanel2.set_property_value(DockPanel.DockKey, Dock.Top);
            _dockPanel2.set_property_value(DockPanel.MarginKey, new Thickness(0, 0, 0, 16));
            const _button3 = new Button();
            _button3.set_property_value(DockPanel.DockKey, Dock.Right);
            _button3.set_property_value(Button.VariantKey, ButtonVariant.Primary);
            _button3.set_property_value(Button.CommandKey, DataContextBinding(_button3, "IssueCodeCommand"));
            _button3.set_property_value(Button.VerticalAlignmentKey, VerticalAlignment.Top);
            const _textBlock4 = new TextBlock();
            _textBlock4.set_property_value(TextBlock.TextKey, "Issue host code");
            _button3.Content = _textBlock4;
            _dockPanel2.AddChild(_button3);
            const _stackPanel5 = new StackPanel();
            _stackPanel5.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            const _textBlock6 = new TextBlock();
            _textBlock6.set_property_value(TextBlock.TextKey, "Hosts");
            _textBlock6.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock6, "H3"));
            _textBlock6.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock6, "Fg0"));
            _stackPanel5.AddChild(_textBlock6);
            const _textBlock7 = new TextBlock();
            _textBlock7.set_property_value(TextBlock.TextKey, "Our machines that host Hosted hives. Each runs a host agent that reports its capacity and places the hives scheduled on it.");
            _textBlock7.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock7, "Body"));
            _textBlock7.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock7, "Fg2"));
            _textBlock7.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            _textBlock7.set_property_value(TextBlock.MarginKey, new Thickness(0, 4, 0, 0));
            _stackPanel5.AddChild(_textBlock7);
            const _textBlock8 = new TextBlock();
            _textBlock8.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock8, "DeniedReason"));
            _textBlock8.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock8, "UiCaption"));
            _textBlock8.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock8, "StateWarningInk"));
            _textBlock8.set_property_value(TextBlock.MarginKey, new Thickness(0, 4, 0, 0));
            _textBlock8.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock8, "DeniedReason", ToVisibility));
            _stackPanel5.AddChild(_textBlock8);
            const _textBlock9 = new TextBlock();
            _textBlock9.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock9, "CommandErrorText"));
            _textBlock9.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock9, "StateDangerInk"));
            _textBlock9.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            _textBlock9.set_property_value(TextBlock.MarginKey, new Thickness(0, 4, 0, 0));
            _textBlock9.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock9, "CommandErrorText", ToVisibility));
            _stackPanel5.AddChild(_textBlock9);
            _dockPanel2.AddChild(_stackPanel5);
            _dockPanel1.AddChild(_dockPanel2);
            const _textBlock10 = new TextBlock();
            _textBlock10.set_property_value(DockPanel.DockKey, Dock.Top);
            _textBlock10.set_property_value(TextBlock.TextKey, "Loading hosts...");
            _textBlock10.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock10, "Fg2"));
            _textBlock10.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock10, "IsLoading", ToVisibility));
            _dockPanel1.AddChild(_textBlock10);
            const _textBlock11 = new TextBlock();
            _textBlock11.set_property_value(DockPanel.DockKey, Dock.Top);
            _textBlock11.set_property_value(TextBlock.TextKey, "No host enrolled yet. Issue a host code and start a host agent with it.");
            _textBlock11.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock11, "Fg2"));
            _textBlock11.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            _textBlock11.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock11, "IsEmpty", ToVisibility));
            _dockPanel1.AddChild(_textBlock11);
            const _textBlock12 = new TextBlock();
            _textBlock12.set_property_value(DockPanel.DockKey, Dock.Top);
            _textBlock12.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock12, "ErrorText"));
            _textBlock12.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock12, "StateDangerInk"));
            _textBlock12.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            _textBlock12.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock12, "IsError", ToVisibility));
            _dockPanel1.AddChild(_textBlock12);
            const _scrollViewer13 = new ScrollViewer();
            _scrollViewer13.set_property_value(ScrollViewer.HorizontalScrollEnabledKey, false);
            _scrollViewer13.set_property_value(ScrollViewer.VisibilityKey, DataContextBinding(_scrollViewer13, "IsPopulated", ToVisibility));
            const _dataGrid14 = new DataGrid();
            _dataGrid14.set_property_value(DataGrid.HorizontalAlignmentKey, HorizontalAlignment.Stretch);
            _dataGrid14.set_property_value(DataGrid.ItemsSourceKey, DataContextBinding(_dataGrid14, "Rows"));
            const _dataGridTemplateColumn15 = new DataGridTemplateColumn();
            _dataGridTemplateColumn15.set_property_value(DataGridTemplateColumn.HeaderKey, "Machine");
            _dataGridTemplateColumn15.set_property_value(DataGridTemplateColumn.MinWidthKey, 120);
            _dataGridTemplateColumn15.set_property_value(DataGridTemplateColumn.CellTemplateKey, DynamicResource(_dataGridTemplateColumn15, "HostMachineCell"));
            _dataGrid14.Columns.Add(_dataGridTemplateColumn15);
            const _dataGridTemplateColumn16 = new DataGridTemplateColumn();
            _dataGridTemplateColumn16.set_property_value(DataGridTemplateColumn.HeaderKey, "Mesh address");
            _dataGridTemplateColumn16.set_property_value(DataGridTemplateColumn.MinWidthKey, 120);
            _dataGridTemplateColumn16.set_property_value(DataGridTemplateColumn.CellTemplateKey, DynamicResource(_dataGridTemplateColumn16, "HostMeshAddressCell"));
            _dataGrid14.Columns.Add(_dataGridTemplateColumn16);
            const _dataGridTemplateColumn17 = new DataGridTemplateColumn();
            _dataGridTemplateColumn17.set_property_value(DataGridTemplateColumn.HeaderKey, "Last report (UTC)");
            _dataGridTemplateColumn17.set_property_value(DataGridTemplateColumn.MinWidthKey, 140);
            _dataGridTemplateColumn17.set_property_value(DataGridTemplateColumn.CellTemplateKey, DynamicResource(_dataGridTemplateColumn17, "HostLastReportCell"));
            _dataGrid14.Columns.Add(_dataGridTemplateColumn17);
            const _dataGridTextColumn18 = new DataGridTextColumn();
            _dataGridTextColumn18.set_property_value(DataGridTextColumn.HeaderKey, "Free slots");
            _dataGridTextColumn18.set_property_value(DataGridTextColumn.MinWidthKey, 80);
            _dataGridTextColumn18.set_property_value(DataGridTextColumn.BindingPathKey, "SlotsLabel");
            _dataGrid14.Columns.Add(_dataGridTextColumn18);
            const _dataGridTemplateColumn19 = new DataGridTemplateColumn();
            _dataGridTemplateColumn19.set_property_value(DataGridTemplateColumn.HeaderKey, "Capacity");
            _dataGridTemplateColumn19.set_property_value(DataGridTemplateColumn.MinWidthKey, 100);
            _dataGridTemplateColumn19.set_property_value(DataGridTemplateColumn.CellTemplateKey, DynamicResource(_dataGridTemplateColumn19, "HostCapacityCell"));
            _dataGrid14.Columns.Add(_dataGridTemplateColumn19);
            const _dataGridTemplateColumn20 = new DataGridTemplateColumn();
            _dataGridTemplateColumn20.set_property_value(DataGridTemplateColumn.HeaderKey, "Placements");
            _dataGridTemplateColumn20.set_property_value(DataGridTemplateColumn.MinWidthKey, 100);
            _dataGridTemplateColumn20.set_property_value(DataGridTemplateColumn.CellTemplateKey, DynamicResource(_dataGridTemplateColumn20, "HostPlacementsCell"));
            _dataGrid14.Columns.Add(_dataGridTemplateColumn20);
            _scrollViewer13.Content = _dataGrid14;
            _dockPanel1.AddChild(_scrollViewer13);
            return _dockPanel1;
        }, HostsPageViewModel);
        t.Set(HostsPageViewModel, _tmpl0);
        const _tmpl21 = new DataTemplate((_data) => {
            const _textBlock22 = new TextBlock();
            _textBlock22.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock22, "Machine"));
            _textBlock22.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock22, "Fg0"));
            _textBlock22.set_property_value(TextBlock.VerticalAlignmentKey, VerticalAlignment.Center);
            return _textBlock22;
        }, HostRowViewModel);
        t.Set("HostMachineCell", _tmpl21);
        const _tmpl23 = new DataTemplate((_data) => {
            const _textBlock24 = new TextBlock();
            _textBlock24.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock24, "MeshAddress"));
            _textBlock24.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock24, "Code"));
            _textBlock24.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock24, "Fg1"));
            _textBlock24.set_property_value(TextBlock.VerticalAlignmentKey, VerticalAlignment.Center);
            return _textBlock24;
        }, HostRowViewModel);
        t.Set("HostMeshAddressCell", _tmpl23);
        const _tmpl25 = new DataTemplate((_data) => {
            const _textBlock26 = new TextBlock();
            _textBlock26.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock26, "LastReportLabel"));
            _textBlock26.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock26, "Code"));
            _textBlock26.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock26, "Fg2"));
            _textBlock26.set_property_value(TextBlock.VerticalAlignmentKey, VerticalAlignment.Center);
            return _textBlock26;
        }, HostRowViewModel);
        t.Set("HostLastReportCell", _tmpl25);
        const _tmpl27 = new DataTemplate((_data) => {
            const _textBlock28 = new TextBlock();
            _textBlock28.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock28, "CapacityLabel"));
            _textBlock28.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock28, "Fg1"));
            _textBlock28.set_property_value(TextBlock.VerticalAlignmentKey, VerticalAlignment.Center);
            _textBlock28.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            return _textBlock28;
        }, HostRowViewModel);
        t.Set("HostCapacityCell", _tmpl27);
        const _tmpl29 = new DataTemplate((_data) => {
            const _textBlock30 = new TextBlock();
            _textBlock30.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock30, "PlacementsLabel"));
            _textBlock30.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock30, "Fg1"));
            _textBlock30.set_property_value(TextBlock.VerticalAlignmentKey, VerticalAlignment.Center);
            _textBlock30.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            return _textBlock30;
        }, HostRowViewModel);
        t.Set("HostPlacementsCell", _tmpl29);
        return t;
    }
    get HostMachineCell() { return this.Resolve("HostMachineCell"); }
    set HostMachineCell(v) { this.Set("HostMachineCell", v); }
    get HostMeshAddressCell() { return this.Resolve("HostMeshAddressCell"); }
    set HostMeshAddressCell(v) { this.Set("HostMeshAddressCell", v); }
    get HostLastReportCell() { return this.Resolve("HostLastReportCell"); }
    set HostLastReportCell(v) { this.Set("HostLastReportCell", v); }
    get HostCapacityCell() { return this.Resolve("HostCapacityCell"); }
    set HostCapacityCell(v) { this.Set("HostCapacityCell", v); }
    get HostPlacementsCell() { return this.Resolve("HostPlacementsCell"); }
    set HostPlacementsCell(v) { this.Set("HostPlacementsCell", v); }
}
