import { ObservedEnvironmentRowViewModel, ObservedEnvironmentsViewModel } from "./observed-environments-view-model.js";
import { PortalNameConfirmDialogViewModel } from "./portal-name-confirm-dialog-view-model.js";
import { PortalSessionService } from "./portal-session-service.js";
import { Border, ContentPresenter, ControlTemplate, DataTemplate, Dock, DockPanel, Grid, ItemsPresenter, Orientation, StackPanel, TargetedSetter, TemplatePropertyTrigger, TextBlock, TextBox, TextWrapping } from "@pragmatic-tech-ai/mural/basic";
import { Button, ButtonVariant } from "@pragmatic-tech-ai/mural/framework/buttons/button.js";
import { DataGridTemplateColumn, DataGridTextColumn } from "@pragmatic-tech-ai/mural/framework/data-grid/data-grid-column.js";
import { DataGrid } from "@pragmatic-tech-ai/mural/framework/data-grid/data-grid.js";
import { ListBox, ListBoxItem } from "@pragmatic-tech-ai/mural/framework/list/list-box.js";
import { ScrollViewer } from "@pragmatic-tech-ai/mural/framework/surfaces/scroll-viewer.js";
import { Application, Color, DataContextBinding, DynamicResource, HorizontalAlignment, ResourceDictionary, Setter, SetterFactory, Style, Thickness, ToVisibility, VerticalAlignment } from "@pragmatic-tech-ai/mural/runtime";
import { Pen, SolidColorBrush } from "@pragmatic-tech-ai/mural/visual-engine";


const _gate_ShellResources = Symbol("ShellResources.ctor");
export class ShellResources extends ResourceDictionary {
    constructor(_g) {
        super();
        if (_g !== _gate_ShellResources) {
            throw new Error("ShellResources is private — use ShellResources.Clone()");
        }
    }
    static Clone() {
        const t = new ShellResources(_gate_ShellResources);
        const _tmpl0 = new ControlTemplate((_templatedParent) => {
            const _scrollViewer1 = new ScrollViewer();
            _scrollViewer1.Name = "PART_Scroll";
            _scrollViewer1.set_property_value(ScrollViewer.HorizontalScrollEnabledKey, false);
            _scrollViewer1.set_property_value(ScrollViewer.VerticalScrollEnabledKey, false);
            const _itemsPresenter2 = new ItemsPresenter();
            _scrollViewer1.Content = _itemsPresenter2;
            return _scrollViewer1;
        });
        t.Set("PortalTable", _tmpl0);
        const _tmpl3 = (() => {
            const _factory = (_templatedParent) => {
                let _border4, _border5, _border6, _contentPresenter7;
                _border4 = new Border();
                _border4.Name = "PART_FocusRing";
                _border4.set_property_value(Border.FillKey, new SolidColorBrush(Color.FromHex('#00000000')));
                _border4.set_property_value(Border.CornerRadiusKey, DynamicResource(_border4, "RadiusMd"));
                _border5 = new Border();
                _border5.Name = "PART_Border";
                _border5.set_property_value(Border.FillKey, new SolidColorBrush(Color.FromHex('#00000000')));
                _border5.set_property_value(Border.CornerRadiusKey, DynamicResource(_border5, "RadiusMd"));
                _border6 = new Border();
                _border6.Name = "PART_Selected";
                _border6.set_property_value(Border.FillKey, new SolidColorBrush(Color.FromHex('#00000000')));
                _border6.set_property_value(Border.CornerRadiusKey, DynamicResource(_border6, "RadiusMd"));
                _contentPresenter7 = new ContentPresenter();
                _contentPresenter7.Name = "PART_HeadlineSlot";
                _contentPresenter7.set_property_value(ContentPresenter.HorizontalAlignmentKey, HorizontalAlignment.Stretch);
                _border6.SetChild(_contentPresenter7);
                _border5.SetChild(_border6);
                _border4.SetChild(_border5);
                return _border4;
            };
            const _tplSet8 = [new TargetedSetter(Border, "Fill", new SetterFactory((_t) => DynamicResource(_t, "SurfaceSelected")), "PART_Selected")];
            const _tplTrig9 = new TemplatePropertyTrigger(ListBoxItem, "IsSelected", true, _tplSet8, undefined);
            const _tplSet10 = [new TargetedSetter(Border, "Fill", new SetterFactory((_t) => DynamicResource(_t, "RowHoverFill")), "PART_Border")];
            const _tplTrig11 = new TemplatePropertyTrigger(ListBoxItem, "IsMouseOver", true, _tplSet10, undefined);
            const _tplSet12 = [new TargetedSetter(Border, "Stroke", ((_e) => { _e.Brush = DynamicResource(_e, "BorderFocus"); _e.Thickness = 2; return _e; })(new Pen()), "PART_FocusRing")];
            const _tplTrig13 = new TemplatePropertyTrigger(ListBoxItem, "IsFocused", true, _tplSet12, undefined);
            return new ControlTemplate(_factory, [_tplTrig9, _tplTrig11, _tplTrig13]);
        })();
        t.Set("PortalTableRowTemplate", _tmpl3);
        const _setter14 = new Setter(ListBoxItem, "Template", _tmpl3);
        const _setter15 = new Setter(TextBlock, "Foreground", new SetterFactory((_t) => DynamicResource(_t, "Fg1")));
        const _style16 = new Style(ListBoxItem, [_setter14, _setter15], undefined, [], []);
        t.Set("PortalTableRow", _style16);
        const _setter17 = new Setter(ListBox, "Template", _tmpl0);
        const _setter18 = new Setter(ListBox, "ItemContainerStyle", _style16);
        const _style19 = new Style(ListBox, [_setter17, _setter18], undefined, [], []);
        t.Set("PortalTableList", _style19);
        const _setter20 = new Setter(Grid, "Margin", new Thickness(8, 4, 8, 4));
        const _style21 = new Style(Grid, [_setter20], undefined, [], []);
        t.Set("PortalTableColumns", _style21);
        const _setter22 = new Setter(TextBlock, "Foreground", new SetterFactory((_t) => DynamicResource(_t, "Fg2")));
        const _style23 = new Style(TextBlock, [_setter22], () => Application.current?.Resources.Resolve("UiCaption"), [], []);
        t.Set("PortalTableHeader", _style23);
        const _setter24 = new Setter(TextBlock, "Margin", new Thickness(18, 0, 0, 0));
        const _style25 = new Style(TextBlock, [_setter24], _style23, [], []);
        t.Set("PortalTableLinkHeader", _style25);
        const _tmpl26 = new DataTemplate((_data) => {
            const _border27 = new Border();
            _border27.set_property_value(Border.FillKey, DynamicResource(_border27, "Bg0"));
            _border27.set_property_value(Border.StrokeKey, ((_e) => { _e.Brush = DynamicResource(_e, "Border"); return _e; })(new Pen()));
            _border27.set_property_value(Border.PaddingKey, new Thickness(16, 8, 16, 8));
            const _dockPanel28 = new DockPanel();
            const _button29 = new Button();
            _button29.set_property_value(DockPanel.DockKey, Dock.Right);
            _button29.set_property_value(Button.VariantKey, ButtonVariant.Text);
            _button29.set_property_value(Button.CommandKey, DataContextBinding(_button29, "LogoutCommand"));
            _button29.set_property_value(Button.MarginKey, new Thickness(12, 0, 0, 0));
            const _textBlock30 = new TextBlock();
            _textBlock30.set_property_value(TextBlock.TextKey, "Log out");
            _button29.Content = _textBlock30;
            _dockPanel28.AddChild(_button29);
            const _button31 = new Button();
            _button31.set_property_value(DockPanel.DockKey, Dock.Right);
            _button31.set_property_value(Button.VariantKey, ButtonVariant.Text);
            _button31.set_property_value(Button.CommandKey, DataContextBinding(_button31, "ChangePasswordCommand"));
            _button31.set_property_value(Button.MarginKey, new Thickness(12, 0, 0, 0));
            _button31.set_property_value(Button.VisibilityKey, DataContextBinding(_button31, "ShowsChangePassword", ToVisibility));
            const _textBlock32 = new TextBlock();
            _textBlock32.set_property_value(TextBlock.TextKey, "Change password");
            _button31.Content = _textBlock32;
            _dockPanel28.AddChild(_button31);
            const _stackPanel33 = new StackPanel();
            _stackPanel33.set_property_value(DockPanel.DockKey, Dock.Right);
            _stackPanel33.set_property_value(StackPanel.OrientationKey, Orientation.Horizontal);
            _stackPanel33.set_property_value(StackPanel.VerticalAlignmentKey, VerticalAlignment.Center);
            const _textBlock34 = new TextBlock();
            _textBlock34.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock34, "Email"));
            _textBlock34.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock34, "UiLabel"));
            _textBlock34.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock34, "Fg0"));
            _textBlock34.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 8, 0));
            _stackPanel33.AddChild(_textBlock34);
            const _textBlock35 = new TextBlock();
            _textBlock35.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock35, "RoleLabel"));
            _textBlock35.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock35, "UiCaption"));
            _textBlock35.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock35, "Fg2"));
            _stackPanel33.AddChild(_textBlock35);
            _dockPanel28.AddChild(_stackPanel33);
            const _stackPanel36 = new StackPanel();
            _stackPanel36.set_property_value(StackPanel.OrientationKey, Orientation.Horizontal);
            _stackPanel36.set_property_value(StackPanel.VerticalAlignmentKey, VerticalAlignment.Center);
            const _textBlock37 = new TextBlock();
            _textBlock37.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock37, "ProductName"));
            _textBlock37.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock37, "UiLabel"));
            _textBlock37.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock37, "Fg0"));
            _textBlock37.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 16, 0));
            _stackPanel36.AddChild(_textBlock37);
            const _textBlock38 = new TextBlock();
            _textBlock38.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock38, "ReadOnlyNotice"));
            _textBlock38.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock38, "UiCaption"));
            _textBlock38.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock38, "StateWarningInk"));
            _textBlock38.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 16, 0));
            _textBlock38.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock38, "ReadOnlyNotice", ToVisibility));
            _stackPanel36.AddChild(_textBlock38);
            const _textBlock39 = new TextBlock();
            _textBlock39.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock39, "AccountNotice"));
            _textBlock39.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock39, "UiCaption"));
            _textBlock39.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock39, "StateSuccessInk"));
            _textBlock39.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 16, 0));
            _textBlock39.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock39, "AccountNotice", ToVisibility));
            _stackPanel36.AddChild(_textBlock39);
            const _textBlock40 = new TextBlock();
            _textBlock40.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock40, "AccessNotice"));
            _textBlock40.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock40, "UiCaption"));
            _textBlock40.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock40, "StateWarningInk"));
            _textBlock40.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 16, 0));
            _textBlock40.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock40, "AccessNotice", ToVisibility));
            _stackPanel36.AddChild(_textBlock40);
            const _textBlock41 = new TextBlock();
            _textBlock41.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock41, "LogoutError"));
            _textBlock41.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock41, "UiCaption"));
            _textBlock41.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock41, "StateDangerInk"));
            _textBlock41.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock41, "LogoutError", ToVisibility));
            _stackPanel36.AddChild(_textBlock41);
            _dockPanel28.AddChild(_stackPanel36);
            _border27.SetChild(_dockPanel28);
            return _border27;
        }, PortalSessionService);
        t.Set(PortalSessionService, _tmpl26);
        const _tmpl42 = new DataTemplate((_data) => {
            const _stackPanel43 = new StackPanel();
            _stackPanel43.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            _stackPanel43.set_property_value(StackPanel.MarginKey, new Thickness(0, 4, 0, 0));
            const _textBlock44 = new TextBlock();
            _textBlock44.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock44, "Message"));
            _textBlock44.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            _textBlock44.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock44, "Fg1"));
            _textBlock44.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 0, 12));
            _stackPanel43.AddChild(_textBlock44);
            const _textBlock45 = new TextBlock();
            _textBlock45.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock45, "PromptText"));
            _textBlock45.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock45, "UiCaption"));
            _textBlock45.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock45, "Fg2"));
            _textBlock45.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 0, 4));
            _stackPanel43.AddChild(_textBlock45);
            const _stackPanel46 = new StackPanel();
            _stackPanel46.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            _stackPanel46.set_property_value(StackPanel.MarginKey, new Thickness(0, 0, 0, 12));
            const _textBox47 = new TextBox();
            _textBox47.set_property_value(TextBox.UsesNativeInputKey, true);
            _textBox47.set_property_value(TextBox.TextKey, DataContextBinding(_textBox47, "Typed"));
            _textBox47.set_property_value(TextBox.PlaceholderKey, DataContextBinding(_textBox47, "Expected"));
            _stackPanel46.AddChild(_textBox47);
            const _textBlock48 = new TextBlock();
            _textBlock48.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock48, "MismatchText"));
            _textBlock48.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock48, "UiCaption"));
            _textBlock48.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock48, "StateDangerInk"));
            _textBlock48.set_property_value(TextBlock.MarginKey, new Thickness(0, 4, 0, 0));
            _textBlock48.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock48, "MismatchText", ToVisibility));
            _stackPanel46.AddChild(_textBlock48);
            _stackPanel43.AddChild(_stackPanel46);
            const _stackPanel49 = new StackPanel();
            _stackPanel49.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            _stackPanel49.set_property_value(StackPanel.VisibilityKey, DataContextBinding(_stackPanel49, "RequiresReason", ToVisibility));
            const _textBlock50 = new TextBlock();
            _textBlock50.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock50, "ReasonLabel"));
            _textBlock50.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock50, "UiCaption"));
            _textBlock50.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock50, "Fg2"));
            _textBlock50.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 0, 4));
            _stackPanel49.AddChild(_textBlock50);
            const _textBox51 = new TextBox();
            _textBox51.set_property_value(TextBox.UsesNativeInputKey, true);
            _textBox51.set_property_value(TextBox.TextKey, DataContextBinding(_textBox51, "Reason"));
            _textBox51.set_property_value(TextBox.MarginKey, new Thickness(0, 0, 0, 12));
            _stackPanel49.AddChild(_textBox51);
            _stackPanel43.AddChild(_stackPanel49);
            const _textBlock52 = new TextBlock();
            _textBlock52.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock52, "ErrorText"));
            _textBlock52.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock52, "StateDangerInk"));
            _textBlock52.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            _textBlock52.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 0, 12));
            _textBlock52.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock52, "ErrorText", ToVisibility));
            _stackPanel43.AddChild(_textBlock52);
            const _stackPanel53 = new StackPanel();
            _stackPanel53.set_property_value(StackPanel.OrientationKey, Orientation.Horizontal);
            _stackPanel53.set_property_value(StackPanel.HorizontalAlignmentKey, HorizontalAlignment.Right);
            const _button54 = new Button();
            _button54.set_property_value(Button.VariantKey, ButtonVariant.Secondary);
            _button54.set_property_value(Button.CommandKey, DataContextBinding(_button54, "CancelCommand"));
            _button54.set_property_value(Button.MarginKey, new Thickness(0, 0, 8, 0));
            const _textBlock55 = new TextBlock();
            _textBlock55.set_property_value(TextBlock.TextKey, "Cancel");
            _button54.Content = _textBlock55;
            _stackPanel53.AddChild(_button54);
            const _button56 = new Button();
            _button56.set_property_value(Button.VariantKey, ButtonVariant.Danger);
            _button56.set_property_value(Button.CommandKey, DataContextBinding(_button56, "ConfirmCommand"));
            const _textBlock57 = new TextBlock();
            _textBlock57.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock57, "ConfirmLabel"));
            _button56.Content = _textBlock57;
            _stackPanel53.AddChild(_button56);
            _stackPanel43.AddChild(_stackPanel53);
            return _stackPanel43;
        }, PortalNameConfirmDialogViewModel);
        t.Set(PortalNameConfirmDialogViewModel, _tmpl42);
        const _tmpl58 = new DataTemplate((_data) => {
            const _border59 = new Border();
            _border59.set_property_value(Border.FillKey, DynamicResource(_border59, "Bg1"));
            _border59.set_property_value(Border.StrokeKey, ((_e) => { _e.Brush = DynamicResource(_e, "Border"); return _e; })(new Pen()));
            _border59.set_property_value(Border.PaddingKey, new Thickness(12, 10, 12, 10));
            const _stackPanel60 = new StackPanel();
            _stackPanel60.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            const _stackPanel61 = new StackPanel();
            _stackPanel61.set_property_value(StackPanel.OrientationKey, Orientation.Horizontal);
            _stackPanel61.set_property_value(StackPanel.MarginKey, new Thickness(0, 0, 0, 8));
            const _textBlock62 = new TextBlock();
            _textBlock62.set_property_value(TextBlock.TextKey, "Environments");
            _textBlock62.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock62, "UiLabel"));
            _textBlock62.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock62, "Fg0"));
            _textBlock62.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 8, 0));
            _stackPanel61.AddChild(_textBlock62);
            const _textBlock63 = new TextBlock();
            _textBlock63.set_property_value(TextBlock.TextKey, "Observed - read-only");
            _textBlock63.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock63, "UiCaption"));
            _textBlock63.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock63, "Fg2"));
            _textBlock63.set_property_value(TextBlock.VerticalAlignmentKey, VerticalAlignment.Center);
            _stackPanel61.AddChild(_textBlock63);
            _stackPanel60.AddChild(_stackPanel61);
            const _textBlock64 = new TextBlock();
            _textBlock64.set_property_value(TextBlock.TextKey, "The hive reports no environments yet.");
            _textBlock64.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock64, "Fg2"));
            _textBlock64.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock64, "IsEmpty", ToVisibility));
            _stackPanel60.AddChild(_textBlock64);
            const _stackPanel65 = new StackPanel();
            _stackPanel65.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            _stackPanel65.set_property_value(StackPanel.VisibilityKey, DataContextBinding(_stackPanel65, "HasRows", ToVisibility));
            const _dataGrid66 = new DataGrid();
            _dataGrid66.set_property_value(DataGrid.HorizontalAlignmentKey, HorizontalAlignment.Stretch);
            _dataGrid66.set_property_value(DataGrid.ItemsSourceKey, DataContextBinding(_dataGrid66, "Rows"));
            const _dataGridTemplateColumn67 = new DataGridTemplateColumn();
            _dataGridTemplateColumn67.set_property_value(DataGridTemplateColumn.HeaderKey, "Environment");
            _dataGridTemplateColumn67.set_property_value(DataGridTemplateColumn.MinWidthKey, 120);
            _dataGridTemplateColumn67.set_property_value(DataGridTemplateColumn.CellTemplateKey, DynamicResource(_dataGridTemplateColumn67, "ObservedEnvNameCell"));
            _dataGrid66.Columns.Add(_dataGridTemplateColumn67);
            const _dataGridTextColumn68 = new DataGridTextColumn();
            _dataGridTextColumn68.set_property_value(DataGridTextColumn.HeaderKey, "Status");
            _dataGridTextColumn68.set_property_value(DataGridTextColumn.MinWidthKey, 80);
            _dataGridTextColumn68.set_property_value(DataGridTextColumn.BindingPathKey, "StatusLabel");
            _dataGrid66.Columns.Add(_dataGridTextColumn68);
            const _dataGridTemplateColumn69 = new DataGridTemplateColumn();
            _dataGridTemplateColumn69.set_property_value(DataGridTemplateColumn.HeaderKey, "Image");
            _dataGridTemplateColumn69.set_property_value(DataGridTemplateColumn.MinWidthKey, 120);
            _dataGridTemplateColumn69.set_property_value(DataGridTemplateColumn.CellTemplateKey, DynamicResource(_dataGridTemplateColumn69, "ObservedEnvImageCell"));
            _dataGrid66.Columns.Add(_dataGridTemplateColumn69);
            const _dataGridTemplateColumn70 = new DataGridTemplateColumn();
            _dataGridTemplateColumn70.set_property_value(DataGridTemplateColumn.HeaderKey, "Detail");
            _dataGridTemplateColumn70.set_property_value(DataGridTemplateColumn.MinWidthKey, 120);
            _dataGridTemplateColumn70.set_property_value(DataGridTemplateColumn.CellTemplateKey, DynamicResource(_dataGridTemplateColumn70, "ObservedEnvDetailCell"));
            _dataGrid66.Columns.Add(_dataGridTemplateColumn70);
            _stackPanel65.AddChild(_dataGrid66);
            _stackPanel60.AddChild(_stackPanel65);
            _border59.SetChild(_stackPanel60);
            return _border59;
        }, ObservedEnvironmentsViewModel);
        t.Set(ObservedEnvironmentsViewModel, _tmpl58);
        const _tmpl71 = new DataTemplate((_data) => {
            const _textBlock72 = new TextBlock();
            _textBlock72.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock72, "Name"));
            _textBlock72.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock72, "UiLabel"));
            _textBlock72.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock72, "Fg0"));
            return _textBlock72;
        }, ObservedEnvironmentRowViewModel);
        t.Set("ObservedEnvNameCell", _tmpl71);
        const _tmpl73 = new DataTemplate((_data) => {
            const _textBlock74 = new TextBlock();
            _textBlock74.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock74, "Image"));
            _textBlock74.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock74, "Fg2"));
            return _textBlock74;
        }, ObservedEnvironmentRowViewModel);
        t.Set("ObservedEnvImageCell", _tmpl73);
        const _tmpl75 = new DataTemplate((_data) => {
            const _textBlock76 = new TextBlock();
            _textBlock76.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock76, "Detail"));
            _textBlock76.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock76, "Fg2"));
            _textBlock76.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            return _textBlock76;
        }, ObservedEnvironmentRowViewModel);
        t.Set("ObservedEnvDetailCell", _tmpl75);
        return t;
    }
    get PortalTable() { return this.Resolve("PortalTable"); }
    set PortalTable(v) { this.Set("PortalTable", v); }
    get PortalTableRowTemplate() { return this.Resolve("PortalTableRowTemplate"); }
    set PortalTableRowTemplate(v) { this.Set("PortalTableRowTemplate", v); }
    get PortalTableRow() { return this.Resolve("PortalTableRow"); }
    set PortalTableRow(v) { this.Set("PortalTableRow", v); }
    get PortalTableList() { return this.Resolve("PortalTableList"); }
    set PortalTableList(v) { this.Set("PortalTableList", v); }
    get PortalTableColumns() { return this.Resolve("PortalTableColumns"); }
    set PortalTableColumns(v) { this.Set("PortalTableColumns", v); }
    get PortalTableHeader() { return this.Resolve("PortalTableHeader"); }
    set PortalTableHeader(v) { this.Set("PortalTableHeader", v); }
    get PortalTableLinkHeader() { return this.Resolve("PortalTableLinkHeader"); }
    set PortalTableLinkHeader(v) { this.Set("PortalTableLinkHeader", v); }
    get ObservedEnvNameCell() { return this.Resolve("ObservedEnvNameCell"); }
    set ObservedEnvNameCell(v) { this.Set("ObservedEnvNameCell", v); }
    get ObservedEnvImageCell() { return this.Resolve("ObservedEnvImageCell"); }
    set ObservedEnvImageCell(v) { this.Set("ObservedEnvImageCell", v); }
    get ObservedEnvDetailCell() { return this.Resolve("ObservedEnvDetailCell"); }
    set ObservedEnvDetailCell(v) { this.Set("ObservedEnvDetailCell", v); }
}
