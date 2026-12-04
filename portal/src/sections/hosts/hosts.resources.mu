// hosts.resources.mu - the Hosts section's views.
//
// HostsPageViewModel (the host list) is presented full-width in the shell's
// content region, matched implicitly by type. Issue host code is the page's
// one action (operator.full); the code it answers is shown once by the shared
// one-time secret page (AppShellResources' template).
//
// The table is a DataGrid (resizable columns); columns that need more than a
// plain bound text use keyed cell templates (the row view-models are
// Observables, so cells are templated by key, not implicitly by type).

import HostsPageViewModel from "./hosts-page-view-model.js"
import HostRowViewModel from "./hosts-page-view-model.js"

resources HostsResources {
    DataTemplate [ DataType = HostsPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            DockPanel [ DockPanel.Dock = Top, Margin = (0,0,0,16) ] {
                Button [ DockPanel.Dock = Right, Variant = Primary, Command = $IssueCodeCommand, VerticalAlignment = Top ] {
                    TextBlock [ Text = "Issue host code" ]
                }
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = "Hosts", Style = @H3, Foreground = @Fg0 ]
                    TextBlock [ Text = "Our machines that host Hosted hives. Each runs a host agent that reports its capacity and places the hives scheduled on it.",
                                Style = @Body, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,4,0,0) ]
                    TextBlock [ Text = $DeniedReason, Style = @UiCaption, Foreground = @StateWarningInk, Margin = (0,4,0,0),
                                Visibility = $DeniedReason << ToVisibility ]
                    TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,4,0,0),
                                Visibility = $CommandErrorText << ToVisibility ]
                }
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Loading hosts...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = "No host enrolled yet. Issue a host code and start a host agent with it.",
                        Foreground = @Fg2, TextWrapping = Wrap, Visibility = $IsEmpty << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $Rows ] {
                    Columns {
                        DataGridTemplateColumn [ Header = "Machine",          MinWidth = 120, CellTemplate = @HostMachineCell ]
                        DataGridTemplateColumn [ Header = "Mesh address",     MinWidth = 120, CellTemplate = @HostMeshAddressCell ]
                        DataGridTemplateColumn [ Header = "Last report (UTC)", MinWidth = 140, CellTemplate = @HostLastReportCell ]
                        DataGridTextColumn     [ Header = "Free slots",       MinWidth = 80,  BindingPath = "SlotsLabel" ]
                        DataGridTemplateColumn [ Header = "Capacity",         MinWidth = 100, CellTemplate = @HostCapacityCell ]
                        DataGridTemplateColumn [ Header = "Placements",       MinWidth = 100, CellTemplate = @HostPlacementsCell ]
                    }
                }
            }
        }
    }

    // Cell templates for the hosts DataGrid's template columns. Free slots is a
    // plain @Fg1 text column; the rest carry a different foreground, a monospace
    // style or wrapping, so they render through a template. The cell's
    // DataContext is the HostRowViewModel.

    DataTemplate x:key="HostMachineCell" [ DataType = HostRowViewModel ] {
        TextBlock [ Text = $Machine, Foreground = @Fg0, VerticalAlignment = Center ]
    }

    DataTemplate x:key="HostMeshAddressCell" [ DataType = HostRowViewModel ] {
        TextBlock [ Text = $MeshAddress, Style = @Code, Foreground = @Fg1, VerticalAlignment = Center ]
    }

    DataTemplate x:key="HostLastReportCell" [ DataType = HostRowViewModel ] {
        TextBlock [ Text = $LastReportLabel, Style = @Code, Foreground = @Fg2, VerticalAlignment = Center ]
    }

    DataTemplate x:key="HostCapacityCell" [ DataType = HostRowViewModel ] {
        TextBlock [ Text = $CapacityLabel, Foreground = @Fg1, VerticalAlignment = Center, TextWrapping = Wrap ]
    }

    DataTemplate x:key="HostPlacementsCell" [ DataType = HostRowViewModel ] {
        TextBlock [ Text = $PlacementsLabel, Foreground = @Fg1, VerticalAlignment = Center, TextWrapping = Wrap ]
    }
}
