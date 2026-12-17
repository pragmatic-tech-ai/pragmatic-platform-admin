// clients.resources.mu - the Clients section's views.
//
// ClientsPageViewModel (the list) and ClientDetailPageViewModel are presented
// full-width in the shell's content region; their templates are matched
// implicitly by type. Both are read-only: clients come from the clients
// ledger's entitlement statements (the client-wide tenant cap, state, limits,
// version; never a price — a plan belongs to each tenant, not the client), so
// there is nothing to create, edit or delete here.
//
// Tables are DataGrids (resizable columns). Plain text columns bind by field;
// richer cells use keyed cell templates typed to the row view-model.

import ClientsPageViewModel from "./clients-page-view-model.js"
import ClientRowViewModel from "./clients-page-view-model.js"
import ClientDetailPageViewModel from "./client-detail-page-view-model.js"
import ClientTenantRowViewModel from "./client-detail-page-view-model.js"

resources ClientsResources {
    DataTemplate [ DataType = ClientsPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            // Page header.
            DockPanel [ DockPanel.Dock = Top, Margin = (0,0,0,16) ] {
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = "Clients", Style = @H3, Foreground = @Fg0 ]
                    TextBlock [ Text = "Organisations and people the clients ledger states, with their tenant cap and limits. Each has tenants, each on its own plan; each tenant runs in exactly one hive.",
                                Style = @Body, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,4,0,0) ]
                    TextBlock [ Text = $DeniedReason, Style = @UiCaption, Foreground = @StateWarningInk, Margin = (0,4,0,0),
                                Visibility = $DeniedReason << ToVisibility ]
                    TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,4,0,0),
                                Visibility = $CommandErrorText << ToVisibility ]
                }
            }

            // State presentation: loading, empty and error.
            TextBlock [ DockPanel.Dock = Top, Text = "Loading clients...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = "No clients yet. They appear once the clients ledger states them.",
                        Foreground = @Fg2, Visibility = $IsEmpty << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

            // Populated: the clients table. A DataGrid drives header + rows from
            // one column model, so columns align and each header boundary carries
            // a drag gripper to resize the pair. The page's ScrollViewer scrolls
            // header and rows together.
            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $Rows ] {
                    Columns {
                        DataGridTemplateColumn [ Header = "Client",       MinWidth = 120, CellTemplate = @ClientNameCell ]
                        DataGridTextColumn     [ Header = "Tenant cap",   MinWidth = 80,  BindingPath = "CapLabel" ]
                        DataGridTextColumn     [ Header = "State",        MinWidth = 80,  BindingPath = "StateLabel" ]
                        DataGridTemplateColumn [ Header = "Limits",       MinWidth = 120, CellTemplate = @ClientLimitsCell ]
                        DataGridTemplateColumn [ Header = "Statement",    MinWidth = 100, CellTemplate = @ClientStatementCell ]
                        DataGridTextColumn     [ Header = "Tenants",      MinWidth = 80,  BindingPath = "TenantCountText" ]
                        DataGridTextColumn     [ Header = "Hives",        MinWidth = 80,  BindingPath = "HiveCountText" ]
                        DataGridTextColumn     [ Header = "Connection",   MinWidth = 100, BindingPath = "ConnectionSummary" ]
                        DataGridTemplateColumn [ Header = "Client since", MinWidth = 100, CellTemplate = @ClientSinceCell ]
                    }
                }
            }
        }
    }

    // Cell templates for the clients DataGrid's template columns. The plain
    // @Fg1 text columns (Tenant cap, State, Tenants, Hives, Connection) are
    // DataGridTextColumns bound by field; these carry a command button, a
    // wrapping cell or a muted foreground, so they render through a template.
    // The cell's DataContext is the ClientRowViewModel.

    // The name opens the client's detail (a Ghost link button).
    DataTemplate x:key="ClientNameCell" [ DataType = ClientRowViewModel ] {
        Button [ Variant = Ghost, Command = $OpenCommand, HorizontalAlignment = Left ] {
            TextBlock [ Text = $DisplayName, Style = @UiLabel ]
        }
    }

    // Limits wrap onto further lines when the column is narrow.
    DataTemplate x:key="ClientLimitsCell" [ DataType = ClientRowViewModel ] {
        TextBlock [ Text = $LimitsLabel, Foreground = @Fg1, TextWrapping = Wrap, VerticalAlignment = Center ]
    }

    // The ledger statement version (muted).
    DataTemplate x:key="ClientStatementCell" [ DataType = ClientRowViewModel ] {
        TextBlock [ Text = $VersionLabel, Foreground = @Fg2, VerticalAlignment = Center ]
    }

    // Client since (muted).
    DataTemplate x:key="ClientSinceCell" [ DataType = ClientRowViewModel ] {
        TextBlock [ Text = $ClientSinceLabel, Foreground = @Fg2, VerticalAlignment = Center ]
    }

    DataTemplate [ DataType = ClientDetailPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            // Page header: back and the client.
            DockPanel [ DockPanel.Dock = Top, Margin = (0,0,0,16) ] {
                StackPanel [ Orientation = Vertical ] {
                    Button [ Variant = Ghost, Command = $BackCommand, HorizontalAlignment = Left, Margin = (0,0,0,8) ] {
                        TextBlock [ Text = "Back to clients" ]
                    }
                    TextBlock [ Text = $DisplayName, Style = @H3, Foreground = @Fg0 ]
                    TextBlock [ Text = $Id, Style = @Code, Foreground = @Fg2, Margin = (0,4,0,0) ]
                    TextBlock [ Text = $DeniedReason, Style = @UiCaption, Foreground = @StateWarningInk, Margin = (0,4,0,0),
                                Visibility = $DeniedReason << ToVisibility ]
                    TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,4,0,0),
                                Visibility = $CommandErrorText << ToVisibility ]
                }
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Loading the client...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                StackPanel [ Orientation = Vertical ] {
                    // Profile: what the clients ledger states (read-only).
                    Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,16) ] {
                        StackPanel [ Orientation = Vertical ] {
                            Grid {
                                ColumnDefinitions {
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                }
                                StackPanel [ Grid.Column = 0, Orientation = Vertical ] {
                                    TextBlock [ Text = "Client id", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $Id, Style = @Code, Foreground = @Fg0 ]
                                }
                                StackPanel [ Grid.Column = 1, Orientation = Vertical ] {
                                    TextBlock [ Text = "Tenant cap", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $CapLabel, Foreground = @Fg0 ]
                                }
                                StackPanel [ Grid.Column = 2, Orientation = Vertical ] {
                                    TextBlock [ Text = "State", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $StateLabel, Foreground = @Fg0 ]
                                }
                                StackPanel [ Grid.Column = 3, Orientation = Vertical ] {
                                    TextBlock [ Text = "Statement", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $VersionLabel, Foreground = @Fg0 ]
                                }
                                StackPanel [ Grid.Column = 4, Orientation = Vertical ] {
                                    TextBlock [ Text = "Client since", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $ClientSinceLabel, Foreground = @Fg0 ]
                                }
                            }
                            TextBlock [ Text = "Limits", Style = @UiCaption, Foreground = @Fg2, Margin = (0,10,0,0) ]
                            TextBlock [ Text = $LimitsLabel, Foreground = @Fg0, TextWrapping = Wrap ]
                            TextBlock [ Text = "Customer admins", Style = @UiCaption, Foreground = @Fg2, Margin = (0,10,0,0) ]
                            TextBlock [ Text = $AdminsLabel, Foreground = @Fg0, TextWrapping = Wrap ]
                        }
                    }

                    // Tenants and their hives.
                    TextBlock [ Text = "Tenants and hives", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    TextBlock [ Text = "No tenants yet. Create one in Tenants.", Foreground = @Fg2,
                                Visibility = $HasNoTenants << ToVisibility ]
                    StackPanel [ Orientation = Vertical, Visibility = $HasTenants << ToVisibility ] {
                        DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $Tenants ] {
                            Columns {
                                DataGridTemplateColumn [ Header = "Tenant",                  MinWidth = 120, CellTemplate = @ClientTenantNameCell ]
                                DataGridTextColumn     [ Header = "Plan",                    MinWidth = 90,  BindingPath = "PlanLabel" ]
                                DataGridTextColumn     [ Header = "State",                   MinWidth = 90,  BindingPath = "StateLabel" ]
                                DataGridTextColumn     [ Header = "Hive",                    MinWidth = 100, BindingPath = "HiveName" ]
                                DataGridTextColumn     [ Header = "Connection",              MinWidth = 100, BindingPath = "ConnectionLabel" ]
                                DataGridTemplateColumn [ Header = "Last check-in",           MinWidth = 100, CellTemplate = @ClientTenantLastSeenCell ]
                                DataGridTemplateColumn [ Header = "Environments (observed)", MinWidth = 120, CellTemplate = @ClientTenantEnvCountCell ]
                            }
                        }
                    }
                }
            }
        }
    }

    // Cell templates for the client detail's tenants DataGrid. Hive and
    // Connection are plain @Fg1 text columns; the rest are stacked or muted, so
    // they render through a template. The cell's DataContext is the
    // ClientTenantRowViewModel.

    // Tenant name over its id.
    DataTemplate x:key="ClientTenantNameCell" [ DataType = ClientTenantRowViewModel ] {
        StackPanel [ Orientation = Vertical ] {
            TextBlock [ Text = $TenantName, Style = @UiLabel, Foreground = @Fg0 ]
            TextBlock [ Text = $TenantId, Style = @UiCaption, Foreground = @Fg2 ]
        }
    }

    // Last check-in (muted).
    DataTemplate x:key="ClientTenantLastSeenCell" [ DataType = ClientTenantRowViewModel ] {
        TextBlock [ Text = $LastSeenLabel, Foreground = @Fg2 ]
    }

    // Observed environment count (muted).
    DataTemplate x:key="ClientTenantEnvCountCell" [ DataType = ClientTenantRowViewModel ] {
        TextBlock [ Text = $EnvCountText, Foreground = @Fg2 ]
    }
}
