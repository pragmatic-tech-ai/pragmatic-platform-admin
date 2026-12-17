// tenants.resources.mu - the Tenants section's views.
//
// TenantsPageViewModel (the list), TenantDetailPageViewModel and
// OwnerPasswordRevealPageViewModel are presented full-width in the shell's
// content region, matched implicitly by type. The
// reveal is a page, not a dialog, so it stays until the operator ticks
// "I've saved it" and continues. NewTenantDialogViewModel renders inside the
// shell's DialogService surface with its own Cancel / Create buttons. The
// tenant detail's observed environments render through the shared
// ObservedEnvironmentsViewModel template (shell resources), read-only; its
// email domains through the TenantEmailDomainsViewModel template here.
//
// Table rows use keyed templates set as the ListBox's ItemTemplate: a ListBox
// resolves implicit-by-type templates only for MuralBase items, and the row
// view-models are Observables. Tables use the PortalTable ListBox template
// (shell resources) so rows span the table width.

import TenantsPageViewModel from "./tenants-page-view-model.js"
import TenantRowViewModel from "./tenants-page-view-model.js"
import TenantDetailPageViewModel from "./tenant-detail-page-view-model.js"
import OwnerPasswordRevealPageViewModel from "./owner-password-reveal-page-view-model.js"
import NewTenantDialogViewModel from "./new-tenant-dialog-view-model.js"
import TenantEmailDomainsViewModel from "./tenant-email-domains-view-model.js"
import EmailDomainApprovalRowViewModel from "./tenant-email-domains-view-model.js"

resources TenantsResources {
    DataTemplate [ DataType = TenantsPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            // Page header with its one primary action.
            DockPanel [ DockPanel.Dock = Top, Margin = (0,0,0,16) ] {
                Button [ DockPanel.Dock = Right, Variant = Primary, Command = $NewCommand, VerticalAlignment = Top ] {
                    TextBlock [ Text = "Create tenant" ]
                }
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = "Tenants", Style = @H3, Foreground = @Fg0 ]
                    TextBlock [ Text = "Customer workspaces. Each is bound to exactly one hive.",
                                Style = @Body, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,4,0,0) ]
                    TextBlock [ Text = $DeniedReason, Style = @UiCaption, Foreground = @StateWarningInk, Margin = (0,4,0,0),
                                Visibility = $DeniedReason << ToVisibility ]
                    TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,4,0,0),
                                Visibility = $CommandErrorText << ToVisibility ]
                }
            }

            // State presentation: loading, empty and error.
            TextBlock [ DockPanel.Dock = Top, Text = "Loading tenants...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = "No tenants yet. Create a tenant for a client; each tenant gets its own hive.",
                        Foreground = @Fg2, Visibility = $IsEmpty << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

            // Populated: the tenants table. A DataGrid drives header + rows from
            // one column model, so columns align and each header boundary carries
            // a drag gripper to resize the pair. The page's ScrollViewer scrolls
            // header and rows together.
            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $Rows ] {
                    Columns {
                        DataGridTemplateColumn [ Header = "Tenant",                 MinWidth = 120, CellTemplate = @TenantNameCell ]
                        DataGridTextColumn     [ Header = "Client",                 MinWidth = 100, BindingPath = "ClientName" ]
                        DataGridTextColumn     [ Header = "Plan",                   MinWidth = 90,  BindingPath = "PlanLabel" ]
                        DataGridTextColumn     [ Header = "State",                  MinWidth = 90,  BindingPath = "StateLabel" ]
                        DataGridTextColumn     [ Header = "Hive (1:1)",             MinWidth = 100, BindingPath = "HiveName" ]
                        DataGridTemplateColumn [ Header = "Hive connection",        MinWidth = 120, CellTemplate = @TenantConnectionCell ]
                        DataGridTextColumn     [ Header = "Environments (observed)", MinWidth = 120, BindingPath = "EnvCountText" ]
                        DataGridTemplateColumn [ Header = "Created",                MinWidth = 100, CellTemplate = @TenantCreatedCell ]
                    }
                }
            }
        }
    }

    // Cell templates for the tenants DataGrid's template columns. The plain
    // @Fg1 text columns (Client, Hive, Environments) are DataGridTextColumns
    // bound by field; these three carry a command button, a stacked two-line
    // cell and a muted (@Fg2) text. The cell's DataContext is the TenantRowViewModel.

    // The tenant name opens the tenant's detail (a Ghost link button).
    DataTemplate x:key="TenantNameCell" [ DataType = TenantRowViewModel ] {
        Button [ Variant = Ghost, Command = $OpenCommand, HorizontalAlignment = Left ] {
            TextBlock [ Text = $DisplayName, Style = @UiLabel ]
        }
    }

    // Connection over last-seen.
    DataTemplate x:key="TenantConnectionCell" [ DataType = TenantRowViewModel ] {
        StackPanel [ Orientation = Vertical, VerticalAlignment = Center ] {
            TextBlock [ Text = $ConnectionLabel, Foreground = @Fg1 ]
            TextBlock [ Text = $LastSeenLabel, Style = @UiCaption, Foreground = @Fg2 ]
        }
    }

    DataTemplate x:key="TenantCreatedCell" [ DataType = TenantRowViewModel ] {
        TextBlock [ Text = $CreatedLabel, Foreground = @Fg2, VerticalAlignment = Center ]
    }

    DataTemplate [ DataType = TenantDetailPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            // Page header: back, the tenant, and Delete.
            DockPanel [ DockPanel.Dock = Top, Margin = (0,0,0,16) ] {
                Button [ DockPanel.Dock = Right, Variant = Danger, Command = $DeleteCommand, VerticalAlignment = Top ] {
                    TextBlock [ Text = "Delete tenant" ]
                }
                Button [ DockPanel.Dock = Right, Variant = Secondary, Command = $ResetOwnerPasswordCommand, VerticalAlignment = Top, Margin = (0,0,8,0) ] {
                    TextBlock [ Text = "Reset Owner password" ]
                }
                StackPanel [ Orientation = Vertical ] {
                    Button [ Variant = Ghost, Command = $BackCommand, HorizontalAlignment = Left, Margin = (0,0,0,8) ] {
                        TextBlock [ Text = "Back" ]
                    }
                    TextBlock [ Text = $DisplayName, Style = @H3, Foreground = @Fg0 ]
                    StackPanel [ Orientation = Horizontal, Margin = (0,4,0,0) ] {
                        TextBlock [ Text = $Id, Style = @Code, Foreground = @Fg2, Margin = (0,0,12,0) ]
                        TextBlock [ Text = "Tenant of", Foreground = @Fg2, Margin = (0,0,4,0) ]
                        TextBlock [ Text = $ClientName, Foreground = @Fg1, Margin = (0,0,12,0) ]
                        TextBlock [ Text = "Created", Foreground = @Fg2, Margin = (0,0,4,0) ]
                        TextBlock [ Text = $CreatedLabel, Foreground = @Fg1 ]
                    }
                    TextBlock [ Text = $DeniedReason, Style = @UiCaption, Foreground = @StateWarningInk, Margin = (0,4,0,0),
                                Visibility = $DeniedReason << ToVisibility ]
                    TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,4,0,0),
                                Visibility = $CommandErrorText << ToVisibility ]
                }
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Loading the tenant...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                StackPanel [ Orientation = Vertical ] {
                    // Hive binding: one tenant, one hive.
                    TextBlock [ Text = "Hive binding", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,4) ]
                    TextBlock [ Text = "One tenant, one hive. The binding is set when the hive is stood up and cannot be moved.",
                                Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,0,0,6) ]
                    Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,16) ] {
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "No hive is bound to this tenant yet.", Foreground = @Fg2,
                                        Visibility = $HasNoHive << ToVisibility ]
                            Grid [ Visibility = $HasHive << ToVisibility ] {
                                ColumnDefinitions {
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                }
                                StackPanel [ Grid.Column = 0, Orientation = Vertical ] {
                                    TextBlock [ Text = "Hive", Style = @UiCaption, Foreground = @Fg2 ]
                                    Button [ Variant = Ghost, Command = $OpenHiveCommand, HorizontalAlignment = Left ] {
                                        TextBlock [ Text = $HiveName, Style = @UiLabel ]
                                    }
                                }
                                StackPanel [ Grid.Column = 1, Orientation = Vertical ] {
                                    TextBlock [ Text = "Connection", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $ConnectionLabel, Foreground = @Fg0 ]
                                    TextBlock [ Text = $LastSeenLabel, Style = @UiCaption, Foreground = @Fg2 ]
                                }
                                StackPanel [ Grid.Column = 2, Orientation = Vertical ] {
                                    TextBlock [ Text = "Cluster", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $ClusterLabel, Foreground = @Fg0 ]
                                }
                            }
                        }
                    }

                    // Billing: the tenant's plan, its own entitlement state and its hives / verified-domains
                    // budget, from the ledger's tenant-scope statement (read-only; the ledger owns it. A client-level
                    // suspend cascades here).
                    TextBlock [ Text = "Billing", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,4) ]
                    TextBlock [ Text = "The tenant's plan, state and budget as the clients ledger states them. A client has no plan of its own; each tenant does.",
                                Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,0,0,6) ]
                    Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,16) ] {
                        Grid {
                            ColumnDefinitions {
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Star ]
                            }
                            StackPanel [ Grid.Column = 0, Orientation = Vertical ] {
                                TextBlock [ Text = "Plan", Style = @UiCaption, Foreground = @Fg2 ]
                                TextBlock [ Text = $PlanLabel, Foreground = @Fg0 ]
                            }
                            StackPanel [ Grid.Column = 1, Orientation = Vertical ] {
                                TextBlock [ Text = "State", Style = @UiCaption, Foreground = @Fg2 ]
                                TextBlock [ Text = $StateLabel, Foreground = @Fg0 ]
                                TextBlock [ Text = $VersionLabel, Style = @UiCaption, Foreground = @Fg2 ]
                            }
                            StackPanel [ Grid.Column = 2, Orientation = Vertical ] {
                                TextBlock [ Text = "Budget", Style = @UiCaption, Foreground = @Fg2 ]
                                TextBlock [ Text = $LimitsLabel, Foreground = @Fg0 ]
                            }
                        }
                    }

                    // The environments the hive observes: read-only.
                    ContentControl [ Content = $Observed ]

                    // The tenant's email domains (TenantEmailDomainsViewModel below).
                    ContentControl [ Content = $EmailDomains, Margin = (0,16,0,0) ]
                }
            }
        }
    }

    // The tenant detail's Email domains block. A control-plane tenant edits one
    // comma-separated list (Save). An in-hive tenant shows what its console
    // reports, read-only. Either way one row per domain shows Approved / Pending
    // (or approved but no longer claimed) and, for operators who may mutate,
    // Approve / Revoke. A failed read shows only here.
    DataTemplate [ DataType = TenantEmailDomainsViewModel ] {
        StackPanel [ Orientation = Vertical ] {
            TextBlock [ Text = "Email domains", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,4) ]
            TextBlock [ Text = "People whose email address is on one of these domains are sent to this tenant's console when they sign in from Plexus.",
                        Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,0,0,6) ]
            Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10) ] {
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = $NoticeText, Foreground = @Fg2, TextWrapping = Wrap,
                                Visibility = $NoticeText << ToVisibility ]
                    TextBlock [ Text = $SourceText, Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,0,0,8),
                                Visibility = $SourceText << ToVisibility ]

                    // Control-plane tenant, operator who may mutate: the editable list.
                    StackPanel [ Orientation = Vertical, Visibility = $IsEditable << ToVisibility ] {
                        TextBox [ UsesNativeInput = true, Text = $DomainsText, Placeholder = "e.g. acme.com, acme.co.uk", Margin = (0,0,0,4) ]
                        TextBlock [ Text = "Separate domains with commas.", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,8) ]
                        StackPanel [ Orientation = Horizontal ] {
                            Button [ Variant = Primary, Command = $SaveCommand, Margin = (0,0,8,0) ] {
                                TextBlock [ Text = "Save" ]
                            }
                            TextBlock [ Text = $SavedText, Style = @UiCaption, Foreground = @Fg2, VerticalAlignment = Center,
                                        Visibility = $SavedText << ToVisibility ]
                        }
                    }

                    // Read-only: the list as one line.
                    TextBlock [ Text = $DomainsLabel, Foreground = @Fg0, TextWrapping = Wrap,
                                Visibility = $HasDomainsLabel << ToVisibility ]

                    // Each domain and its approval (in-hive and control-plane tenants).
                    StackPanel [ Orientation = Vertical, Margin = (0,8,0,0), Visibility = $HasApprovals << ToVisibility ] {
                        TextBlock [ Text = $ApprovalsCaption,
                                    Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,0,0,6) ]
                        ListBox [ Style = @PortalTableList, HorizontalAlignment = Stretch, ItemsSource = $Approvals, ItemTemplate = @EmailDomainApprovalRowTemplate ]
                    }

                    TextBlock [ Text = $SharedWithText, Style = @UiCaption, Foreground = @StateWarningInk, TextWrapping = Wrap, Margin = (0,8,0,0),
                                Visibility = $HasSharedWithLine << ToVisibility ]
                    TextBlock [ Text = $VerifyNoticeText, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,8,0,0),
                                Visibility = $VerifyNoticeText << ToVisibility ]
                    TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,8,0,0),
                                Visibility = $ErrorText << ToVisibility ]
                }
            }
        }
    }

    // One domain of a tenant: its state, whether its TXT record was seen and when
    // it was last looked up, the record to add (a second line under the domain),
    // and, for operators who may mutate, Approve, Revoke or Verify.
    DataTemplate x:key="EmailDomainApprovalRowTemplate" [ DataType = EmailDomainApprovalRowViewModel ] {
        StackPanel [ Orientation = Vertical, Margin = (4,2,4,2) ] {
            Grid {
                ColumnDefinitions {
                    ColumnDefinition [ Width = GridLength.Star ]
                    ColumnDefinition [ Width = GridLength.Star ]
                    ColumnDefinition [ Width = GridLength.Star ]
                    ColumnDefinition [ Width = GridLength.Star ]
                    ColumnDefinition [ Width = GridLength.Auto ]
                }
                TextBlock [ Grid.Column = 0, Text = $Domain, Style = @Code, Foreground = @Fg0, VerticalAlignment = Center ]
                TextBlock [ Grid.Column = 1, Text = $StatusLabel, Foreground = @Fg1, VerticalAlignment = Center ]
                StackPanel [ Grid.Column = 2, Orientation = Vertical, VerticalAlignment = Center ] {
                    TextBlock [ Text = $VerificationLabel, Foreground = @Fg1 ]
                    TextBlock [ Text = $LastCheckedText, Style = @UiCaption, Foreground = @Fg2 ]
                }
                TextBlock [ Grid.Column = 3, Text = $SharedWithText, Style = @UiCaption, Foreground = @StateWarningInk, TextWrapping = Wrap, VerticalAlignment = Center ]
                StackPanel [ Grid.Column = 4, Orientation = Horizontal, VerticalAlignment = Center ] {
                    Button [ Variant = Primary, Command = $ApproveCommand, Visibility = $CanApprove << ToVisibility ] {
                        TextBlock [ Text = "Approve" ]
                    }
                    Button [ Variant = Secondary, Command = $VerifyCommand, Visibility = $CanVerify << ToVisibility ] {
                        TextBlock [ Text = "Verify" ]
                    }
                    Button [ Variant = Secondary, Command = $RevokeCommand, Visibility = $CanRevoke << ToVisibility ] {
                        TextBlock [ Text = "Revoke" ]
                    }
                }
            }
            StackPanel [ Orientation = Horizontal, Margin = (0,2,0,0), Visibility = $HasRecord << ToVisibility ] {
                TextBlock [ Text = "TXT", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,8,0) ]
                TextBlock [ Text = $RecordName, Style = @Code, Foreground = @Fg1, Margin = (0,0,8,0) ]
                TextBlock [ Text = $RecordValue, Style = @Code, Foreground = @Fg1 ]
            }
        }
    }

    // The new Owner's one-time password. Shown once; leaving needs "I've saved it".
    DataTemplate [ DataType = OwnerPasswordRevealPageViewModel ] {
        StackPanel [ Orientation = Vertical, Margin = (24,20,24,20) ] {
            TextBlock [ Text = $Heading, Style = @H3, Foreground = @Fg0 ]
            Border [ Fill = @StateWarningSoft, Padding = (12,10,12,10), Margin = (0,8,0,0), Visibility = $HasWarning << ToVisibility ] {
                TextBlock [ Text = $Warning, Foreground = @StateDangerInk, TextWrapping = Wrap ]
            }
            StackPanel [ Orientation = Horizontal, Margin = (0,4,0,16) ] {
                TextBlock [ Text = "Owner password for", Foreground = @Fg2, Margin = (0,0,4,0) ]
                TextBlock [ Text = $Email, Foreground = @Fg0 ]
            }
            Border [ Fill = @StateWarningSoft, Padding = (12,10,12,10), Margin = (0,0,0,16) ] {
                TextBlock [ Text = "This password is shown once. Copy it now and pass it to the tenant's Owner over a secure channel. It cannot be shown again.",
                            Foreground = @StateWarningInk, TextWrapping = Wrap ]
            }
            Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,8) ] {
                DockPanel {
                    Button [ DockPanel.Dock = Right, Variant = Secondary, Command = $CopyCommand, Margin = (12,0,0,0) ] {
                        TextBlock [ Text = "Copy" ]
                    }
                    TextBlock [ Text = $Value, Style = @Code, Foreground = @Fg0, VerticalAlignment = Center ]
                }
            }
            TextBlock [ Text = $CopyStatus, Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,12),
                        Visibility = $CopyStatus << ToVisibility ]
            StackPanel [ Orientation = Horizontal, Margin = (0,0,0,16) ] {
                Checkbox [ IsChecked = $Saved, VerticalAlignment = Center, Margin = (0,0,8,0) ]
                TextBlock [ Text = "I've saved it", Foreground = @Fg0, VerticalAlignment = Center ]
            }
            Button [ Variant = Primary, Command = $ConfirmSavedCommand, HorizontalAlignment = Left ] {
                TextBlock [ Text = $ContinueLabel ]
            }
        }
    }

    // Create tenant.
    DataTemplate [ DataType = NewTenantDialogViewModel ] {
        StackPanel [ Orientation = Vertical, Margin = (0,4,0,0) ] {
            TextBlock [ Text = "A tenant is a customer workspace. It is served by exactly one hive. Its first Owner receives a one-time password.",
                        TextWrapping = Wrap, Foreground = @Fg2, Margin = (0,0,0,12) ]
            TextBlock [ Text = "Client", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            ComboBox [ ItemsSource = $Clients, SelectedItem = $SelectedClient, Placeholder = "Choose client",
                       HorizontalAlignment = Stretch, Margin = (0,0,0,12) ]
            TextBlock [ Text = "Tenant id", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            TextBox [ UsesNativeInput = true, Text = $Id, Placeholder = "Tenant id (lowercase a-z, 0-9, -)", Margin = (0,0,0,4) ]
            TextBlock [ Text = $IdErrorText, Style = @UiCaption, Foreground = @StateDangerInk, Margin = (0,0,0,4),
                        Visibility = $IdErrorText << ToVisibility ]
            TextBlock [ Text = "Display name", Style = @UiCaption, Foreground = @Fg2, Margin = (0,8,0,4) ]
            TextBox [ UsesNativeInput = true, Text = $DisplayName, Placeholder = "e.g. Tailspin Production", Margin = (0,0,0,12) ]
            TextBlock [ Text = "Owner email", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            TextBox [ UsesNativeInput = true, InputPurpose = Email, Text = $OwnerEmail, Placeholder = "owner@example.com", Margin = (0,0,0,12) ]
            TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,12),
                        Visibility = $ErrorText << ToVisibility ]
            StackPanel [ Orientation = Horizontal, HorizontalAlignment = Right ] {
                Button [ Variant = Secondary, Command = $CancelCommand, Margin = (0,0,8,0) ] {
                    TextBlock [ Text = "Cancel" ]
                }
                Button [ Variant = Primary, Command = $ConfirmCommand ] {
                    TextBlock [ Text = "Create tenant" ]
                }
            }
        }
    }
}
