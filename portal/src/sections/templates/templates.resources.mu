// templates.resources.mu - the Hive Templates section's views.
//
// TemplatesPageViewModel is presented full-width in the shell's content region,
// matched implicitly by type: the template library across the org's enabled
// sources, filtered by source and free text. A row opens
// TemplateDetailPageViewModel (the read-only manifest, payload components and
// parameter schema); New template and Edit open TemplateEditorPageViewModel, and
// the sources surface (TemplateSourcesPageViewModel) is platform-admin only.
// AddSourceDialogViewModel renders inside the shell's DialogService surface with
// its own Cancel / Confirm buttons.
//
// The tables are DataGrids: one column model drives header and rows. Cells that
// are more than plain text (the name link, the row actions) render through keyed
// cell templates whose DataContext is the row view-model.

import TemplatesPageViewModel from "./templates-page-view-model.js"
import TemplateRowViewModel from "./templates-page-view-model.js"
import TemplateDetailPageViewModel from "./template-detail-page-view-model.js"
import TemplateComponentRowViewModel from "./template-detail-page-view-model.js"
import TemplateParameterRowViewModel from "./template-detail-page-view-model.js"
import TemplateSourcesPageViewModel from "./template-sources-page-view-model.js"
import TemplateSourceRowViewModel from "./template-sources-page-view-model.js"
import TemplateEditorPageViewModel from "./template-editor-page-view-model.js"
import EditableComponentRowViewModel from "./template-editor-page-view-model.js"
import EditableParameterRowViewModel from "./template-editor-page-view-model.js"
import CapabilityToggleViewModel from "./template-editor-page-view-model.js"
import AddSourceDialogViewModel from "./add-source-dialog-view-model.js"

resources TemplatesResources {
    // The vertical panel the editor's component, parameter and capability lists stack their rows in (an ItemsControl
    // with no explicit panel renders nothing in this Mural).
    ItemsPanelTemplate x:key="TemplateEditorListPanel" {
        StackPanel [ Orientation = Vertical ]
    }

    // The library: toolbar, filters, then the templates table.
    DataTemplate [ DataType = TemplatesPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            TextBlock [ DockPanel.Dock = Top, Text = "Hive templates", Style = @H3, Foreground = @Fg0, Margin = (0,0,0,6) ]
            TextBlock [ DockPanel.Dock = Top, Text = "Templates the hive can deploy, across the sources your org reads. Publishing is for platform admins.",
                        Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,0,0,16) ]

            // Toolbar: filters on the left, New template / Manage sources on the right.
            DockPanel [ DockPanel.Dock = Top, Margin = (0,0,0,12) ] {
                StackPanel [ DockPanel.Dock = Right, Orientation = Horizontal, VerticalAlignment = Top ] {
                    Button [ Variant = Secondary, Command = $ManageSourcesCommand, Margin = (0,0,8,0) ] {
                        TextBlock [ Text = "Manage sources" ]
                    }
                    Button [ Variant = Primary, Command = $NewCommand ] {
                        TextBlock [ Text = "New template" ]
                    }
                }
                StackPanel [ Orientation = Horizontal ] {
                    ComboBox [ ItemsSource = $SourceFilters, SelectedItem = $SelectedSource, Width = 200, Margin = (0,0,8,0) ]
                    TextBox [ UsesNativeInput = true, Text = $FilterText, Placeholder = "Filter by name", Width = 220 ]
                }
            }

            TextBlock [ DockPanel.Dock = Top, Text = $DeniedReason, Style = @UiCaption, Foreground = @StateWarningInk, Margin = (0,0,0,8),
                        Visibility = $DeniedReason << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,8),
                        Visibility = $CommandErrorText << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = "Loading templates...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap,
                        Visibility = $IsError << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = "No templates in the catalog yet.", Foreground = @Fg2,
                        Visibility = $IsEmpty << ToVisibility ]

            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = "No templates match the filter.", Foreground = @Fg2,
                                Visibility = $HasNoTemplates << ToVisibility ]
                    DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $Templates, Visibility = $HasTemplates << ToVisibility ] {
                        Columns {
                            DataGridTemplateColumn [ Header = "Name",         MinWidth = 160, CellTemplate = @TemplateNameCell ]
                            DataGridTextColumn     [ Header = "Source",       MinWidth = 140, BindingPath = "SourceLabel" ]
                            DataGridTextColumn     [ Header = "Version",      MinWidth = 90,  BindingPath = "VersionLabel" ]
                            DataGridTextColumn     [ Header = "Kind",         MinWidth = 110, BindingPath = "KindLabel" ]
                            DataGridTextColumn     [ Header = "Capabilities", MinWidth = 140, BindingPath = "CapabilitiesLabel" ]
                            DataGridTextColumn     [ Header = "Tier",         MinWidth = 100, BindingPath = "TierLabel" ]
                            DataGridTextColumn     [ Header = "Updated",      MinWidth = 120, BindingPath = "UpdatedLabel" ]
                            DataGridTemplateColumn [ Header = "",             MinWidth = 90,  CellTemplate = @TemplateDeleteCell ]
                        }
                    }
                }
            }
        }
    }

    // The template library's cell templates. The cell's DataContext is the TemplateRowViewModel.
    DataTemplate x:key="TemplateNameCell" [ DataType = TemplateRowViewModel ] {
        Button [ Variant = Ghost, Command = $OpenCommand, HorizontalAlignment = Left ] {
            TextBlock [ Text = $DisplayName, Style = @UiLabel ]
        }
    }

    DataTemplate x:key="TemplateDeleteCell" [ DataType = TemplateRowViewModel ] {
        Button [ Variant = Danger, Command = $DeleteCommand, Visibility = $ShowsDelete << ToVisibility ] {
            TextBlock [ Text = "Delete" ]
        }
    }

    // One template's read-only detail.
    DataTemplate [ DataType = TemplateDetailPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            StackPanel [ DockPanel.Dock = Top, Orientation = Vertical, Margin = (0,0,0,16) ] {
                Button [ Variant = Ghost, Command = $BackCommand, HorizontalAlignment = Left, Margin = (0,0,0,8) ] {
                    TextBlock [ Text = "Back" ]
                }
                DockPanel {
                    StackPanel [ DockPanel.Dock = Right, Orientation = Horizontal, VerticalAlignment = Top ] {
                        Button [ Variant = Secondary, Command = $EditCommand, Margin = (0,0,8,0),
                                 Visibility = $ShowsEdit << ToVisibility ] {
                            TextBlock [ Text = "Edit" ]
                        }
                        Button [ Variant = Danger, Command = $DeleteCommand,
                                 Visibility = $ShowsDelete << ToVisibility ] {
                            TextBlock [ Text = "Delete template" ]
                        }
                    }
                    StackPanel [ Orientation = Vertical ] {
                        TextBlock [ Text = $DisplayName, Style = @H3, Foreground = @Fg0 ]
                        StackPanel [ Orientation = Horizontal, Margin = (0,4,0,0) ] {
                            TextBlock [ Text = $Id, Style = @Code, Foreground = @Fg2, Margin = (0,0,12,0) ]
                            TextBlock [ Text = $VersionLabel, Foreground = @Fg1 ]
                        }
                    }
                }
                TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,4,0,0),
                            Visibility = $CommandErrorText << ToVisibility ]
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Loading the template...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap,
                        Visibility = $IsError << ToVisibility ]

            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                StackPanel [ Orientation = Vertical ] {
                    // Manifest overview.
                    Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,16) ] {
                        Grid {
                            RowDefinitions {
                                RowDefinition [ Height = GridLength.Auto ]
                                RowDefinition [ Height = GridLength.Auto ]
                            }
                            ColumnDefinitions {
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Star ]
                            }
                            StackPanel [ Grid.Row = 0, Grid.Column = 0, Orientation = Vertical ] {
                                TextBlock [ Text = "Source", Style = @UiCaption, Foreground = @Fg2 ]
                                TextBlock [ Text = $SourceLabel, Foreground = @Fg0 ]
                            }
                            StackPanel [ Grid.Row = 0, Grid.Column = 1, Orientation = Vertical ] {
                                TextBlock [ Text = "Kind", Style = @UiCaption, Foreground = @Fg2 ]
                                TextBlock [ Text = $KindLabel, Foreground = @Fg0 ]
                            }
                            StackPanel [ Grid.Row = 0, Grid.Column = 2, Orientation = Vertical ] {
                                TextBlock [ Text = "Governance tier", Style = @UiCaption, Foreground = @Fg2 ]
                                TextBlock [ Text = $TierLabel, Foreground = @Fg0 ]
                            }
                            StackPanel [ Grid.Row = 1, Grid.Column = 0, Orientation = Vertical, Margin = (0,10,0,0) ] {
                                TextBlock [ Text = "Capabilities", Style = @UiCaption, Foreground = @Fg2 ]
                                TextBlock [ Text = $CapabilitiesLabel, Foreground = @Fg0 ]
                            }
                            StackPanel [ Grid.Row = 1, Grid.Column = 1, Orientation = Vertical, Margin = (0,10,0,0) ] {
                                TextBlock [ Text = "Updated", Style = @UiCaption, Foreground = @Fg2 ]
                                TextBlock [ Text = $UpdatedLabel, Foreground = @Fg0 ]
                            }
                        }
                    }

                    TextBlock [ Text = "Description", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    TextBlock [ Text = $Description, Foreground = @Fg0, TextWrapping = Wrap, Margin = (0,0,0,16) ]

                    // Payload components (pinned by digest).
                    TextBlock [ Text = "Payload components", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $Components, Margin = (0,0,0,16) ] {
                        Columns {
                            DataGridTextColumn [ Header = "Component", MinWidth = 140, BindingPath = "Name" ]
                            DataGridTextColumn [ Header = "Chart",     MinWidth = 200, BindingPath = "Chart" ]
                            DataGridTextColumn [ Header = "Digest",    MinWidth = 220, BindingPath = "DigestLabel" ]
                        }
                    }

                    // Parameter schema.
                    TextBlock [ Text = "Parameters", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    TextBlock [ Text = "This template declares no parameters.", Foreground = @Fg2,
                               Visibility = $HasNoParameters << ToVisibility ]
                    DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $Parameters, Visibility = $HasParameters << ToVisibility ] {
                        Columns {
                            DataGridTextColumn [ Header = "Name",     MinWidth = 140, BindingPath = "Name" ]
                            DataGridTextColumn [ Header = "Type",     MinWidth = 90,  BindingPath = "TypeLabel" ]
                            DataGridTextColumn [ Header = "Required", MinWidth = 90,  BindingPath = "RequiredLabel" ]
                            DataGridTextColumn [ Header = "Default",  MinWidth = 120, BindingPath = "DefaultLabel" ]
                            DataGridTextColumn [ Header = "Values",   MinWidth = 160, BindingPath = "ValuesLabel" ]
                        }
                    }
                }
            }
        }
    }

    // The template sources surface.
    DataTemplate [ DataType = TemplateSourcesPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            StackPanel [ DockPanel.Dock = Top, Orientation = Vertical, Margin = (0,0,0,16) ] {
                Button [ Variant = Ghost, Command = $BackCommand, HorizontalAlignment = Left, Margin = (0,0,0,8) ] {
                    TextBlock [ Text = "Back" ]
                }
                DockPanel {
                    Button [ DockPanel.Dock = Right, Variant = Primary, Command = $AddCommand, VerticalAlignment = Top ] {
                        TextBlock [ Text = "Add source" ]
                    }
                    StackPanel [ Orientation = Vertical ] {
                        TextBlock [ Text = "Template sources", Style = @H3, Foreground = @Fg0 ]
                        TextBlock [ Text = "Where the library reads templates. The global and org-catalog sources are built in; add your own OCI registries. Credentials are shown by reference name only.",
                                    Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,2,0,0) ]
                    }
                }
                TextBlock [ Text = $DeniedReason, Style = @UiCaption, Foreground = @StateWarningInk, Margin = (0,4,0,0),
                            Visibility = $DeniedReason << ToVisibility ]
                TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,4,0,0),
                            Visibility = $CommandErrorText << ToVisibility ]
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Loading sources...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap,
                        Visibility = $IsError << ToVisibility ]

            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $Sources ] {
                    Columns {
                        DataGridTextColumn     [ Header = "Source",     MinWidth = 150, BindingPath = "DisplayName" ]
                        DataGridTextColumn     [ Header = "Kind",       MinWidth = 150, BindingPath = "KindLabel" ]
                        DataGridTextColumn     [ Header = "Endpoint",   MinWidth = 200, BindingPath = "Endpoint" ]
                        DataGridTextColumn     [ Header = "Credential", MinWidth = 150, BindingPath = "CredentialLabel" ]
                        DataGridTextColumn     [ Header = "Templates",  MinWidth = 110, BindingPath = "TemplateCountLabel" ]
                        DataGridTextColumn     [ Header = "Status",     MinWidth = 90,  BindingPath = "StatusLabel" ]
                        DataGridTemplateColumn [ Header = "",           MinWidth = 160, CellTemplate = @TemplateSourceActionsCell ]
                    }
                }
            }
        }
    }

    // The sources table's action cell. The cell's DataContext is the TemplateSourceRowViewModel; built-in sources
    // show no actions.
    DataTemplate x:key="TemplateSourceActionsCell" [ DataType = TemplateSourceRowViewModel ] {
        StackPanel [ Orientation = Horizontal, Visibility = $ShowsActions << ToVisibility ] {
            Button [ Variant = Secondary, Command = $ToggleCommand, Margin = (0,0,8,0) ] {
                TextBlock [ Text = $ToggleText ]
            }
            Button [ Variant = Danger, Command = $RemoveCommand ] {
                TextBlock [ Text = "Remove" ]
            }
        }
    }

    // The template editor: compose payload components, the parameter schema, declared capabilities, placement and
    // the governance tier, then publish into the org catalog. Used for a new template and for editing an org-catalog
    // one (the id is read-only when editing). Save validates on submit and reports the first problem inline.
    DataTemplate [ DataType = TemplateEditorPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            StackPanel [ DockPanel.Dock = Top, Orientation = Vertical, Margin = (0,0,0,16) ] {
                Button [ Variant = Ghost, Command = $CancelCommand, HorizontalAlignment = Left, Margin = (0,0,0,8) ] {
                    TextBlock [ Text = "Back" ]
                }
                TextBlock [ Text = $Header, Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = "A template deploys a workload into the hive. Compose its payload charts, the parameters an instance fills, the platform capabilities it needs, placement and the default governance tier. Publishing adds it to your org catalog.",
                            Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,2,0,0) ]
            }

            // Save / Cancel pinned at the bottom, with the command's error above them.
            StackPanel [ DockPanel.Dock = Bottom, Orientation = Vertical, Margin = (0,12,0,0) ] {
                TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,8),
                            Visibility = $CommandErrorText << ToVisibility ]
                TextBlock [ Text = $DeniedReason, Style = @UiCaption, Foreground = @StateWarningInk, Margin = (0,0,0,8),
                            Visibility = $DeniedReason << ToVisibility ]
                StackPanel [ Orientation = Horizontal, HorizontalAlignment = Right ] {
                    Button [ Variant = Secondary, Command = $CancelCommand, Margin = (0,0,8,0) ] {
                        TextBlock [ Text = "Cancel" ]
                    }
                    Button [ Variant = Primary, Command = $SaveCommand ] {
                        TextBlock [ Text = "Publish template" ]
                    }
                }
            }

            ScrollViewer [ HorizontalScrollEnabled = false ] {
                StackPanel [ Orientation = Vertical ] {
                    // Identity.
                    TextBlock [ Text = "Template id", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                    TextBox [ UsesNativeInput = true, Text = $Id, Placeholder = "e.g. acme-web", Margin = (0,0,0,12),
                              Visibility = $IsIdEditable << ToVisibility ]
                    TextBlock [ Text = $Id, Style = @Code, Foreground = @Fg1, Margin = (0,0,0,12),
                                Visibility = $IsEdit << ToVisibility ]
                    TextBlock [ Text = "Display name", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                    TextBox [ UsesNativeInput = true, Text = $DisplayName, Placeholder = "e.g. Acme Web App", Margin = (0,0,0,12) ]
                    TextBlock [ Text = "Version", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                    TextBox [ UsesNativeInput = true, Text = $Version, Placeholder = "e.g. 1.0.0", Margin = (0,0,0,12) ]
                    TextBlock [ Text = "Description (optional)", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                    TextBox [ UsesNativeInput = true, Text = $Description, Margin = (0,0,0,16) ]

                    // Payload components.
                    DockPanel [ Margin = (0,0,0,6) ] {
                        Button [ DockPanel.Dock = Right, Variant = Secondary, Command = $AddComponentCommand, VerticalAlignment = Center ] {
                            TextBlock [ Text = "Add component" ]
                        }
                        TextBlock [ Text = "Payload components", Style = @UiLabel, Foreground = @Fg1, VerticalAlignment = Center ]
                    }
                    ItemsControl [ ItemsSource = $Components, ItemsPanel = @TemplateEditorListPanel, ItemTemplate = @TemplateEditorComponentRow, Margin = (0,0,0,16) ]

                    // Parameters.
                    DockPanel [ Margin = (0,0,0,6) ] {
                        Button [ DockPanel.Dock = Right, Variant = Secondary, Command = $AddParameterCommand, VerticalAlignment = Center ] {
                            TextBlock [ Text = "Add parameter" ]
                        }
                        TextBlock [ Text = "Parameters", Style = @UiLabel, Foreground = @Fg1, VerticalAlignment = Center ]
                    }
                    ItemsControl [ ItemsSource = $Parameters, ItemsPanel = @TemplateEditorListPanel, ItemTemplate = @TemplateEditorParameterRow, Margin = (0,0,0,16) ]

                    // Declared capabilities.
                    TextBlock [ Text = "Capabilities", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    ItemsControl [ ItemsSource = $Capabilities, ItemsPanel = @TemplateEditorListPanel, ItemTemplate = @TemplateEditorCapabilityRow, Margin = (0,0,0,16) ]

                    // Placement.
                    TextBlock [ Text = "Placement", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    StackPanel [ Orientation = Horizontal, Margin = (0,0,0,8) ] {
                        StackPanel [ Orientation = Vertical, Margin = (0,0,16,0) ] {
                            TextBlock [ Text = "Slots", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                            TextBox [ UsesNativeInput = true, Text = $Slots, Width = 90 ]
                        }
                        StackPanel [ Orientation = Vertical, Margin = (0,0,16,0) ] {
                            TextBlock [ Text = "CPU (optional)", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                            TextBox [ UsesNativeInput = true, Text = $Cpu, Placeholder = "e.g. 500m", Width = 140 ]
                        }
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "Memory (optional)", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                            TextBox [ UsesNativeInput = true, Text = $Memory, Placeholder = "e.g. 512Mi", Width = 140 ]
                        }
                    }
                    StackPanel [ Orientation = Horizontal, Margin = (0,0,0,16) ] {
                        Checkbox [ IsChecked = $Singleton, VerticalAlignment = Center, Margin = (0,0,8,0) ]
                        TextBlock [ Text = "Singleton (at most one instance per target)", Foreground = @Fg0, VerticalAlignment = Center ]
                    }

                    // Governance.
                    TextBlock [ Text = "Governance tier", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                    ComboBox [ ItemsSource = $Tiers, SelectedItem = $SelectedTier, Width = 280 ]
                }
            }
        }
    }

    // One editable payload component. The cell's DataContext is the EditableComponentRowViewModel. The chart comes
    // from a Source (combobox) plus an image/chart reference within it; Custom passes a full reference through.
    DataTemplate x:key="TemplateEditorComponentRow" [ DataType = EditableComponentRowViewModel ] {
        Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,8) ] {
            DockPanel {
                Button [ DockPanel.Dock = Right, Variant = Ghost, Command = $RemoveCommand, VerticalAlignment = Top ] {
                    TextBlock [ Text = "Remove" ]
                }
                StackPanel [ Orientation = Vertical ] {
                    StackPanel [ Orientation = Horizontal, Margin = (0,0,0,8) ] {
                        StackPanel [ Orientation = Vertical, Margin = (0,0,16,0) ] {
                            TextBlock [ Text = "Name", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                            TextBox [ UsesNativeInput = true, Text = $Name, Placeholder = "e.g. web", Width = 180 ]
                        }
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "Source", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                            ComboBox [ ItemsSource = $Sources, SelectedItem = $SelectedSource, Width = 220 ]
                        }
                    }
                    TextBlock [ Text = "Image / chart reference", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                    TextBox [ UsesNativeInput = true, Text = $Reference, Placeholder = $ReferencePlaceholder, Margin = (0,0,0,8) ]
                    TextBlock [ Text = "Digest (optional)", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                    TextBox [ UsesNativeInput = true, Text = $Digest, Placeholder = "sha256:..." ]
                }
            }
        }
    }

    // One editable parameter. The cell's DataContext is the EditableParameterRowViewModel.
    DataTemplate x:key="TemplateEditorParameterRow" [ DataType = EditableParameterRowViewModel ] {
        Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,8) ] {
            DockPanel {
                Button [ DockPanel.Dock = Right, Variant = Ghost, Command = $RemoveCommand, VerticalAlignment = Top ] {
                    TextBlock [ Text = "Remove" ]
                }
                StackPanel [ Orientation = Vertical ] {
                    StackPanel [ Orientation = Horizontal, Margin = (0,0,0,8) ] {
                        StackPanel [ Orientation = Vertical, Margin = (0,0,16,0) ] {
                            TextBlock [ Text = "Name", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                            TextBox [ UsesNativeInput = true, Text = $Name, Placeholder = "e.g. replicas", Width = 180 ]
                        }
                        StackPanel [ Orientation = Vertical, Margin = (0,0,16,0) ] {
                            TextBlock [ Text = "Type", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                            ComboBox [ ItemsSource = $Types, SelectedItem = $SelectedType, Width = 180 ]
                        }
                        StackPanel [ Orientation = Horizontal, VerticalAlignment = Bottom ] {
                            Checkbox [ IsChecked = $Required, VerticalAlignment = Center, Margin = (0,0,8,0) ]
                            TextBlock [ Text = "Required", Foreground = @Fg0, VerticalAlignment = Center ]
                        }
                    }
                    StackPanel [ Orientation = Horizontal ] {
                        StackPanel [ Orientation = Vertical, Margin = (0,0,16,0) ] {
                            TextBlock [ Text = "Default (optional)", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                            TextBox [ UsesNativeInput = true, Text = $Default, Width = 180 ]
                        }
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "Allowed values (enum, comma separated)", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                            TextBox [ UsesNativeInput = true, Text = $Values, Placeholder = "e.g. small, medium, large", Width = 320 ]
                        }
                    }
                    TextBlock [ Text = "Help (optional)", Style = @UiCaption, Foreground = @Fg2, Margin = (0,8,0,4) ]
                    TextBox [ UsesNativeInput = true, Text = $Help ]
                }
            }
        }
    }

    // One capability toggle. The cell's DataContext is the CapabilityToggleViewModel.
    DataTemplate x:key="TemplateEditorCapabilityRow" [ DataType = CapabilityToggleViewModel ] {
        StackPanel [ Orientation = Horizontal, Margin = (0,0,0,6) ] {
            Checkbox [ IsChecked = $IsOn, VerticalAlignment = Center, Margin = (0,0,8,0) ]
            StackPanel [ Orientation = Vertical ] {
                TextBlock [ Text = $Label, Foreground = @Fg0 ]
                TextBlock [ Text = $Hint, Style = @UiCaption, Foreground = @Fg2 ]
            }
        }
    }

    // Add template source.
    DataTemplate [ DataType = AddSourceDialogViewModel ] {
        StackPanel [ Orientation = Vertical, Margin = (0,4,0,0) ] {
            TextBlock [ Text = "An OCI registry the library reads templates from, alongside the built-in sources. Give the name of a stored credential to authenticate — never paste a secret here.",
                        TextWrapping = Wrap, Foreground = @Fg2, Margin = (0,0,0,12) ]
            TextBlock [ Text = "Source id", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            TextBox [ UsesNativeInput = true, Text = $Id, Placeholder = "e.g. acme-registry", Margin = (0,0,0,12) ]
            TextBlock [ Text = "Display name", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            TextBox [ UsesNativeInput = true, Text = $DisplayName, Placeholder = "e.g. Acme registry", Margin = (0,0,0,12) ]
            TextBlock [ Text = "Endpoint", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            TextBox [ UsesNativeInput = true, Text = $Endpoint, Placeholder = "e.g. oci://ghcr.io/acme/templates", Margin = (0,0,0,12) ]
            TextBlock [ Text = "Credential reference (optional)", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            TextBox [ UsesNativeInput = true, Text = $CredentialRef, Placeholder = "e.g. acme-registry-pull", Margin = (0,0,0,12) ]
            StackPanel [ Orientation = Horizontal, Margin = (0,0,0,12) ] {
                Checkbox [ IsChecked = $Enabled, VerticalAlignment = Center, Margin = (0,0,8,0) ]
                TextBlock [ Text = "Enabled", Foreground = @Fg0, VerticalAlignment = Center ]
            }
            TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,12),
                        Visibility = $ErrorText << ToVisibility ]
            StackPanel [ Orientation = Horizontal, HorizontalAlignment = Right ] {
                Button [ Variant = Secondary, Command = $CancelCommand, Margin = (0,0,8,0) ] {
                    TextBlock [ Text = "Cancel" ]
                }
                Button [ Variant = Primary, Command = $ConfirmCommand ] {
                    TextBlock [ Text = "Add source" ]
                }
            }
        }
    }
}
