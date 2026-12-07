import { ApprovalsSectionService } from "../sections/approvals/approvals-section-service.js";
import { PendingApprovalsBadgeViewModel } from "../sections/approvals/pending-approvals-badge-view-model.js";
import { ObservedEnvironmentRowViewModel, ObservedEnvironmentsViewModel } from "./observed-environments-view-model.js";
import { PortalNameConfirmDialogViewModel } from "./portal-name-confirm-dialog-view-model.js";
import { PortalSessionService } from "./portal-session-service.js";
import { Border, ContentPresenter, ControlTemplate, DataTemplate, Dock, DockPanel, Grid, ItemsPresenter, Orientation, StackPanel, TargetedSetter, TemplatePropertyTrigger, TextBlock, TextBox, TextWrapping } from "@pragmatic-tech-ai/mural/basic";
import { ContentControl } from "@pragmatic-tech-ai/mural/framework/base/content-control.js";
import { Button, ButtonVariant } from "@pragmatic-tech-ai/mural/framework/buttons/button.js";
import { DataGridTemplateColumn, DataGridTextColumn } from "@pragmatic-tech-ai/mural/framework/data-grid/data-grid-column.js";
import { DataGrid } from "@pragmatic-tech-ai/mural/framework/data-grid/data-grid.js";
import { ListBox, ListBoxItem } from "@pragmatic-tech-ai/mural/framework/list/list-box.js";
import { ScrollViewer } from "@pragmatic-tech-ai/mural/framework/surfaces/scroll-viewer.js";
import { Application, Color, DataContextBinding, DynamicResource, HorizontalAlignment, ResourceDictionary, ServiceBinding, ServiceProvider, Setter, SetterFactory, Style, Thickness, ToVisibility, VerticalAlignment } from "@pragmatic-tech-ai/mural/runtime";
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
            const _contentControl36 = new ContentControl();
            _contentControl36.set_property_value(DockPanel.DockKey, Dock.Right);
            _contentControl36.set_property_value(ContentControl.ContentKey, ServiceBinding(_contentControl36, ServiceProvider.tokenFor(ApprovalsSectionService), "Badge"));
            _contentControl36.set_property_value(ContentControl.VerticalAlignmentKey, VerticalAlignment.Center);
            _dockPanel28.AddChild(_contentControl36);
            const _stackPanel37 = new StackPanel();
            _stackPanel37.set_property_value(StackPanel.OrientationKey, Orientation.Horizontal);
            _stackPanel37.set_property_value(StackPanel.VerticalAlignmentKey, VerticalAlignment.Center);
            const _textBlock38 = new TextBlock();
            _textBlock38.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock38, "ProductName"));
            _textBlock38.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock38, "UiLabel"));
            _textBlock38.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock38, "Fg0"));
            _textBlock38.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 16, 0));
            _stackPanel37.AddChild(_textBlock38);
            const _textBlock39 = new TextBlock();
            _textBlock39.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock39, "ReadOnlyNotice"));
            _textBlock39.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock39, "UiCaption"));
            _textBlock39.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock39, "StateWarningInk"));
            _textBlock39.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 16, 0));
            _textBlock39.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock39, "ReadOnlyNotice", ToVisibility));
            _stackPanel37.AddChild(_textBlock39);
            const _textBlock40 = new TextBlock();
            _textBlock40.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock40, "AccountNotice"));
            _textBlock40.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock40, "UiCaption"));
            _textBlock40.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock40, "StateSuccessInk"));
            _textBlock40.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 16, 0));
            _textBlock40.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock40, "AccountNotice", ToVisibility));
            _stackPanel37.AddChild(_textBlock40);
            const _textBlock41 = new TextBlock();
            _textBlock41.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock41, "AccessNotice"));
            _textBlock41.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock41, "UiCaption"));
            _textBlock41.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock41, "StateWarningInk"));
            _textBlock41.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 16, 0));
            _textBlock41.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock41, "AccessNotice", ToVisibility));
            _stackPanel37.AddChild(_textBlock41);
            const _textBlock42 = new TextBlock();
            _textBlock42.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock42, "LogoutError"));
            _textBlock42.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock42, "UiCaption"));
            _textBlock42.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock42, "StateDangerInk"));
            _textBlock42.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock42, "LogoutError", ToVisibility));
            _stackPanel37.AddChild(_textBlock42);
            _dockPanel28.AddChild(_stackPanel37);
            _border27.SetChild(_dockPanel28);
            return _border27;
        }, PortalSessionService);
        t.Set(PortalSessionService, _tmpl26);
        const _tmpl43 = new DataTemplate((_data) => {
            const _button44 = new Button();
            _button44.set_property_value(Button.VariantKey, ButtonVariant.Secondary);
            _button44.set_property_value(Button.CommandKey, DataContextBinding(_button44, "OpenCommand"));
            _button44.set_property_value(Button.MarginKey, new Thickness(0, 0, 16, 0));
            _button44.set_property_value(Button.VisibilityKey, DataContextBinding(_button44, "IsVisible", ToVisibility));
            const _textBlock45 = new TextBlock();
            _textBlock45.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock45, "Text"));
            _button44.Content = _textBlock45;
            return _button44;
        }, PendingApprovalsBadgeViewModel);
        t.Set(PendingApprovalsBadgeViewModel, _tmpl43);
        const _tmpl46 = new DataTemplate((_data) => {
            const _stackPanel47 = new StackPanel();
            _stackPanel47.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            _stackPanel47.set_property_value(StackPanel.MarginKey, new Thickness(0, 4, 0, 0));
            const _textBlock48 = new TextBlock();
            _textBlock48.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock48, "Message"));
            _textBlock48.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            _textBlock48.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock48, "Fg1"));
            _textBlock48.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 0, 12));
            _stackPanel47.AddChild(_textBlock48);
            const _textBlock49 = new TextBlock();
            _textBlock49.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock49, "PromptText"));
            _textBlock49.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock49, "UiCaption"));
            _textBlock49.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock49, "Fg2"));
            _textBlock49.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 0, 4));
            _stackPanel47.AddChild(_textBlock49);
            const _stackPanel50 = new StackPanel();
            _stackPanel50.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            _stackPanel50.set_property_value(StackPanel.MarginKey, new Thickness(0, 0, 0, 12));
            const _textBox51 = new TextBox();
            _textBox51.set_property_value(TextBox.UsesNativeInputKey, true);
            _textBox51.set_property_value(TextBox.TextKey, DataContextBinding(_textBox51, "Typed"));
            _textBox51.set_property_value(TextBox.PlaceholderKey, DataContextBinding(_textBox51, "Expected"));
            _stackPanel50.AddChild(_textBox51);
            const _textBlock52 = new TextBlock();
            _textBlock52.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock52, "MismatchText"));
            _textBlock52.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock52, "UiCaption"));
            _textBlock52.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock52, "StateDangerInk"));
            _textBlock52.set_property_value(TextBlock.MarginKey, new Thickness(0, 4, 0, 0));
            _textBlock52.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock52, "MismatchText", ToVisibility));
            _stackPanel50.AddChild(_textBlock52);
            _stackPanel47.AddChild(_stackPanel50);
            const _stackPanel53 = new StackPanel();
            _stackPanel53.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            _stackPanel53.set_property_value(StackPanel.VisibilityKey, DataContextBinding(_stackPanel53, "RequiresReason", ToVisibility));
            const _textBlock54 = new TextBlock();
            _textBlock54.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock54, "ReasonLabel"));
            _textBlock54.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock54, "UiCaption"));
            _textBlock54.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock54, "Fg2"));
            _textBlock54.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 0, 4));
            _stackPanel53.AddChild(_textBlock54);
            const _textBox55 = new TextBox();
            _textBox55.set_property_value(TextBox.UsesNativeInputKey, true);
            _textBox55.set_property_value(TextBox.TextKey, DataContextBinding(_textBox55, "Reason"));
            _textBox55.set_property_value(TextBox.MarginKey, new Thickness(0, 0, 0, 12));
            _stackPanel53.AddChild(_textBox55);
            _stackPanel47.AddChild(_stackPanel53);
            const _textBlock56 = new TextBlock();
            _textBlock56.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock56, "ErrorText"));
            _textBlock56.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock56, "StateDangerInk"));
            _textBlock56.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            _textBlock56.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 0, 12));
            _textBlock56.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock56, "ErrorText", ToVisibility));
            _stackPanel47.AddChild(_textBlock56);
            const _stackPanel57 = new StackPanel();
            _stackPanel57.set_property_value(StackPanel.OrientationKey, Orientation.Horizontal);
            _stackPanel57.set_property_value(StackPanel.HorizontalAlignmentKey, HorizontalAlignment.Right);
            const _button58 = new Button();
            _button58.set_property_value(Button.VariantKey, ButtonVariant.Secondary);
            _button58.set_property_value(Button.CommandKey, DataContextBinding(_button58, "CancelCommand"));
            _button58.set_property_value(Button.MarginKey, new Thickness(0, 0, 8, 0));
            const _textBlock59 = new TextBlock();
            _textBlock59.set_property_value(TextBlock.TextKey, "Cancel");
            _button58.Content = _textBlock59;
            _stackPanel57.AddChild(_button58);
            const _button60 = new Button();
            _button60.set_property_value(Button.VariantKey, ButtonVariant.Danger);
            _button60.set_property_value(Button.CommandKey, DataContextBinding(_button60, "ConfirmCommand"));
            const _textBlock61 = new TextBlock();
            _textBlock61.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock61, "ConfirmLabel"));
            _button60.Content = _textBlock61;
            _stackPanel57.AddChild(_button60);
            _stackPanel47.AddChild(_stackPanel57);
            return _stackPanel47;
        }, PortalNameConfirmDialogViewModel);
        t.Set(PortalNameConfirmDialogViewModel, _tmpl46);
        const _tmpl62 = new DataTemplate((_data) => {
            const _border63 = new Border();
            _border63.set_property_value(Border.FillKey, DynamicResource(_border63, "Bg1"));
            _border63.set_property_value(Border.StrokeKey, ((_e) => { _e.Brush = DynamicResource(_e, "Border"); return _e; })(new Pen()));
            _border63.set_property_value(Border.PaddingKey, new Thickness(12, 10, 12, 10));
            const _stackPanel64 = new StackPanel();
            _stackPanel64.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            const _stackPanel65 = new StackPanel();
            _stackPanel65.set_property_value(StackPanel.OrientationKey, Orientation.Horizontal);
            _stackPanel65.set_property_value(StackPanel.MarginKey, new Thickness(0, 0, 0, 8));
            const _textBlock66 = new TextBlock();
            _textBlock66.set_property_value(TextBlock.TextKey, "Environments");
            _textBlock66.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock66, "UiLabel"));
            _textBlock66.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock66, "Fg0"));
            _textBlock66.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 8, 0));
            _stackPanel65.AddChild(_textBlock66);
            const _textBlock67 = new TextBlock();
            _textBlock67.set_property_value(TextBlock.TextKey, "Observed - read-only");
            _textBlock67.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock67, "UiCaption"));
            _textBlock67.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock67, "Fg2"));
            _textBlock67.set_property_value(TextBlock.VerticalAlignmentKey, VerticalAlignment.Center);
            _stackPanel65.AddChild(_textBlock67);
            _stackPanel64.AddChild(_stackPanel65);
            const _textBlock68 = new TextBlock();
            _textBlock68.set_property_value(TextBlock.TextKey, "The hive reports no environments yet.");
            _textBlock68.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock68, "Fg2"));
            _textBlock68.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock68, "IsEmpty", ToVisibility));
            _stackPanel64.AddChild(_textBlock68);
            const _stackPanel69 = new StackPanel();
            _stackPanel69.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            _stackPanel69.set_property_value(StackPanel.VisibilityKey, DataContextBinding(_stackPanel69, "HasRows", ToVisibility));
            const _dataGrid70 = new DataGrid();
            _dataGrid70.set_property_value(DataGrid.HorizontalAlignmentKey, HorizontalAlignment.Stretch);
            _dataGrid70.set_property_value(DataGrid.ItemsSourceKey, DataContextBinding(_dataGrid70, "Rows"));
            const _dataGridTemplateColumn71 = new DataGridTemplateColumn();
            _dataGridTemplateColumn71.set_property_value(DataGridTemplateColumn.HeaderKey, "Environment");
            _dataGridTemplateColumn71.set_property_value(DataGridTemplateColumn.MinWidthKey, 120);
            _dataGridTemplateColumn71.set_property_value(DataGridTemplateColumn.CellTemplateKey, DynamicResource(_dataGridTemplateColumn71, "ObservedEnvNameCell"));
            _dataGrid70.Columns.Add(_dataGridTemplateColumn71);
            const _dataGridTextColumn72 = new DataGridTextColumn();
            _dataGridTextColumn72.set_property_value(DataGridTextColumn.HeaderKey, "Status");
            _dataGridTextColumn72.set_property_value(DataGridTextColumn.MinWidthKey, 80);
            _dataGridTextColumn72.set_property_value(DataGridTextColumn.BindingPathKey, "StatusLabel");
            _dataGrid70.Columns.Add(_dataGridTextColumn72);
            const _dataGridTemplateColumn73 = new DataGridTemplateColumn();
            _dataGridTemplateColumn73.set_property_value(DataGridTemplateColumn.HeaderKey, "Image");
            _dataGridTemplateColumn73.set_property_value(DataGridTemplateColumn.MinWidthKey, 120);
            _dataGridTemplateColumn73.set_property_value(DataGridTemplateColumn.CellTemplateKey, DynamicResource(_dataGridTemplateColumn73, "ObservedEnvImageCell"));
            _dataGrid70.Columns.Add(_dataGridTemplateColumn73);
            const _dataGridTemplateColumn74 = new DataGridTemplateColumn();
            _dataGridTemplateColumn74.set_property_value(DataGridTemplateColumn.HeaderKey, "Detail");
            _dataGridTemplateColumn74.set_property_value(DataGridTemplateColumn.MinWidthKey, 120);
            _dataGridTemplateColumn74.set_property_value(DataGridTemplateColumn.CellTemplateKey, DynamicResource(_dataGridTemplateColumn74, "ObservedEnvDetailCell"));
            _dataGrid70.Columns.Add(_dataGridTemplateColumn74);
            _stackPanel69.AddChild(_dataGrid70);
            _stackPanel64.AddChild(_stackPanel69);
            _border63.SetChild(_stackPanel64);
            return _border63;
        }, ObservedEnvironmentsViewModel);
        t.Set(ObservedEnvironmentsViewModel, _tmpl62);
        const _tmpl75 = new DataTemplate((_data) => {
            const _textBlock76 = new TextBlock();
            _textBlock76.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock76, "Name"));
            _textBlock76.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock76, "UiLabel"));
            _textBlock76.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock76, "Fg0"));
            return _textBlock76;
        }, ObservedEnvironmentRowViewModel);
        t.Set("ObservedEnvNameCell", _tmpl75);
        const _tmpl77 = new DataTemplate((_data) => {
            const _textBlock78 = new TextBlock();
            _textBlock78.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock78, "Image"));
            _textBlock78.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock78, "Fg2"));
            return _textBlock78;
        }, ObservedEnvironmentRowViewModel);
        t.Set("ObservedEnvImageCell", _tmpl77);
        const _tmpl79 = new DataTemplate((_data) => {
            const _textBlock80 = new TextBlock();
            _textBlock80.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock80, "Detail"));
            _textBlock80.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock80, "Fg2"));
            _textBlock80.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            return _textBlock80;
        }, ObservedEnvironmentRowViewModel);
        t.Set("ObservedEnvDetailCell", _tmpl79);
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
