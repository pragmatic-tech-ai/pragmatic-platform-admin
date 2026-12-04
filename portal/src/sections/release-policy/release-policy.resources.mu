// release-policy.resources.mu - the Release Policy section's views.
//
// ReleasePolicyPageViewModel is presented full-width in the shell's content
// region, matched implicitly by type: the policy rules (one per tenant and per
// hive), the versions gated for each tenant, each hive's selected target, the
// fleet-wide rollout status (observed) and the adoption ledger. The
// rule editor (PolicyEditDialogViewModel) and Gate a version
// (GateDialogViewModel) render inside the shell's DialogService surface with
// their own buttons.
//
// Tables use keyed row templates set as the ListBox's ItemTemplate (a ListBox
// resolves implicit templates only for MuralBase items) and the shared
// PortalTable ListBox template.

import ReleasePolicyPageViewModel from "./release-policy-page-view-model.js"
import PolicyRuleRowViewModel from "./release-policy-page-view-model.js"
import GatedVersionRowViewModel from "./release-policy-page-view-model.js"
import AdoptionLedgerRowViewModel from "./release-policy-page-view-model.js"
import SelectedTargetRowViewModel from "./release-policy-fleet-rows.js"
import RolloutRowViewModel from "./release-policy-fleet-rows.js"
import PolicyEditDialogViewModel from "./policy-edit-dialog-view-model.js"
import GateDialogViewModel from "./gate-dialog-view-model.js"

resources ReleasePolicyResources {
    DataTemplate [ DataType = ReleasePolicyPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            DockPanel [ DockPanel.Dock = Top, Margin = (0,0,0,16) ] {
                Button [ DockPanel.Dock = Right, Variant = Primary, Command = $GateCommand, VerticalAlignment = Top ] {
                    TextBlock [ Text = "Gate a version" ]
                }
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = "Release Policy", Style = @H3, Foreground = @Fg0 ]
                    TextBlock [ Text = "Which versions each hive is allowed to adopt, and the record of what each hive did adopt. Rolls run in the hive; outcomes are recorded here.",
                                Style = @Body, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,4,0,0) ]
                    TextBlock [ Text = $DeniedReason, Style = @UiCaption, Foreground = @StateWarningInk, Margin = (0,4,0,0),
                                Visibility = $DeniedReason << ToVisibility ]
                    TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,4,0,0),
                                Visibility = $CommandErrorText << ToVisibility ]
                }
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Loading the release policy...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = "No tenants, gated versions or adoptions yet. Rules appear here once a tenant exists.",
                        Foreground = @Fg2, TextWrapping = Wrap, Visibility = $IsEmpty << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                StackPanel [ Orientation = Vertical ] {
                    // Policy rules: a tenant's applies to every hive of it; a
                    // hive's narrows it (unset values inherit the tenant's).
                    TextBlock [ Text = "Policy rules", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $PolicyRows, Margin = (0,0,0,20) ] {
                        Columns {
                            DataGridTemplateColumn [ Header = "Applies to",       MinWidth = 100, CellTemplate = @PolicyAppliesToCell ]
                            DataGridTemplateColumn [ Header = "Scope",            MinWidth = 80,  CellTemplate = @PolicyScopeCell ]
                            DataGridTextColumn     [ Header = "Channels",         MinWidth = 100, BindingPath = "ChannelsLabel" ]
                            DataGridTextColumn     [ Header = "Minimum version",  MinWidth = 120, BindingPath = "MinVersionLabel" ]
                            DataGridTemplateColumn [ Header = "Hold",             MinWidth = 100, CellTemplate = @PolicyHoldCell ]
                            DataGridTemplateColumn [ Header = "",                 MinWidth = 80,  CellTemplate = @PolicyEditCell ]
                        }
                    }

                    // Gated versions: allowed for a tenant, subject to its rules.
                    TextBlock [ Text = "Gated versions", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    TextBlock [ Text = "No version is gated for any tenant yet.", Foreground = @Fg2, Margin = (0,0,0,20),
                                Visibility = $HasNoGated << ToVisibility ]
                    StackPanel [ Orientation = Vertical, Visibility = $HasGated << ToVisibility ] {
                        DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $GatedRows, Margin = (0,0,0,20) ] {
                            Columns {
                                DataGridTemplateColumn [ Header = "Client / tenant", MinWidth = 100, CellTemplate = @GatedOwnerCell ]
                                DataGridTemplateColumn [ Header = "Version",         MinWidth = 100, CellTemplate = @GatedVersionCell ]
                                DataGridTemplateColumn [ Header = "Gated",           MinWidth = 100, CellTemplate = @GatedGatedCell ]
                                DataGridTextColumn     [ Header = "Adoptable?",      MinWidth = 100, BindingPath = "BlockedLabel" ]
                                DataGridTemplateColumn [ Header = "",                MinWidth = 80,  CellTemplate = @GatedUngateCell ]
                            }
                        }
                    }

                    // Selected targets: the version each hive's tenant chose.
                    TextBlock [ Text = "Selected targets", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    TextBlock [ Text = "No hive has a target selected yet.", Foreground = @Fg2, Margin = (0,0,0,20),
                                Visibility = $HasNoTargets << ToVisibility ]
                    StackPanel [ Orientation = Vertical, Visibility = $HasTargets << ToVisibility ] {
                        DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $TargetRows, Margin = (0,0,0,20) ] {
                            Columns {
                                DataGridTemplateColumn [ Header = "Hive",           MinWidth = 100, CellTemplate = @TargetHiveCell ]
                                DataGridTextColumn     [ Header = "Client / tenant", MinWidth = 100, BindingPath = "OwnerLabel" ]
                                DataGridTemplateColumn [ Header = "Target version", MinWidth = 100, CellTemplate = @TargetVersionCell ]
                                DataGridTemplateColumn [ Header = "Selected",       MinWidth = 100, CellTemplate = @TargetSelectedCell ]
                            }
                        }
                    }

                    // Rollout status: every hive environment against its target (observed).
                    StackPanel [ Orientation = Horizontal, Margin = (0,0,0,6) ] {
                        TextBlock [ Text = "Rollout status", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,8,0) ]
                        TextBlock [ Text = "Observed - read-only", Style = @UiCaption, Foreground = @Fg2, VerticalAlignment = Center ]
                    }
                    TextBlock [ Text = "No rollout information yet.", Foreground = @Fg2, Margin = (0,0,0,20),
                                Visibility = $HasNoRollouts << ToVisibility ]
                    StackPanel [ Orientation = Vertical, Visibility = $HasRollouts << ToVisibility ] {
                        DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $RolloutRows, Margin = (0,0,0,20) ] {
                            Columns {
                                DataGridTemplateColumn [ Header = "Hive",           MinWidth = 100, CellTemplate = @RolloutHiveCell ]
                                DataGridTextColumn     [ Header = "Client / tenant", MinWidth = 100, BindingPath = "OwnerLabel" ]
                                DataGridTemplateColumn [ Header = "Environment",    MinWidth = 100, CellTemplate = @RolloutEnvironmentCell ]
                                DataGridTemplateColumn [ Header = "Target",         MinWidth = 100, CellTemplate = @RolloutTargetCell ]
                                DataGridTemplateColumn [ Header = "Running",        MinWidth = 100, CellTemplate = @RolloutRunningCell ]
                                DataGridTextColumn     [ Header = "Status",         MinWidth = 80,  BindingPath = "StatusLabel" ]
                            }
                        }
                    }

                    // The adoption ledger: what each hive did, newest first.
                    TextBlock [ Text = "Adoption ledger", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    TextBlock [ Text = "No adoptions recorded yet. When a tenant adopts a version, the hive reports the outcome here.",
                                Foreground = @Fg2, TextWrapping = Wrap, Visibility = $HasNoLedger << ToVisibility ]
                    StackPanel [ Orientation = Vertical, Visibility = $HasLedger << ToVisibility ] {
                        DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $LedgerRows ] {
                            Columns {
                                DataGridTemplateColumn [ Header = "Recorded", MinWidth = 100, CellTemplate = @LedgerWhenCell ]
                                DataGridTemplateColumn [ Header = "Hive",     MinWidth = 100, CellTemplate = @LedgerHiveCell ]
                                DataGridTemplateColumn [ Header = "Outcome",  MinWidth = 100, CellTemplate = @LedgerActionCell ]
                                DataGridTemplateColumn [ Header = "Version",  MinWidth = 100, CellTemplate = @LedgerVersionCell ]
                            }
                        }
                    }
                }
            }
        }
    }

    // Cell templates for the DataGrid template columns below. Plain @Fg1 text
    // cells are DataGridTextColumns bound by field; the rest carry a style, a
    // non-default foreground, wrapping or a command button, so they render through
    // a template. Each cell's DataContext is its row view-model.

    // Policy rules.
    DataTemplate x:key="PolicyAppliesToCell" [ DataType = PolicyRuleRowViewModel ] {
        TextBlock [ Text = $AppliesToLabel, Style = @UiLabel, Foreground = @Fg0, VerticalAlignment = Center ]
    }

    DataTemplate x:key="PolicyScopeCell" [ DataType = PolicyRuleRowViewModel ] {
        TextBlock [ Text = $ScopeLabel, Foreground = @Fg2, VerticalAlignment = Center ]
    }

    DataTemplate x:key="PolicyHoldCell" [ DataType = PolicyRuleRowViewModel ] {
        TextBlock [ Text = $HoldLabel, Foreground = @Fg1, TextWrapping = Wrap, VerticalAlignment = Center ]
    }

    DataTemplate x:key="PolicyEditCell" [ DataType = PolicyRuleRowViewModel ] {
        Button [ Variant = Ghost, Command = $EditCommand, HorizontalAlignment = Left ] {
            TextBlock [ Text = "Edit" ]
        }
    }

    // Gated versions.
    DataTemplate x:key="GatedOwnerCell" [ DataType = GatedVersionRowViewModel ] {
        TextBlock [ Text = $OwnerLabel, Foreground = @Fg0, VerticalAlignment = Center ]
    }

    DataTemplate x:key="GatedVersionCell" [ DataType = GatedVersionRowViewModel ] {
        TextBlock [ Text = $Version, Style = @Code, Foreground = @Fg1, VerticalAlignment = Center ]
    }

    DataTemplate x:key="GatedGatedCell" [ DataType = GatedVersionRowViewModel ] {
        TextBlock [ Text = $GatedLabel, Style = @Code, Foreground = @Fg2, VerticalAlignment = Center ]
    }

    DataTemplate x:key="GatedUngateCell" [ DataType = GatedVersionRowViewModel ] {
        Button [ Variant = Ghost, Command = $UngateCommand, HorizontalAlignment = Left ] {
            TextBlock [ Text = "Ungate" ]
        }
    }

    // Selected targets.
    DataTemplate x:key="TargetHiveCell" [ DataType = SelectedTargetRowViewModel ] {
        TextBlock [ Text = $HiveLabel, Foreground = @Fg0 ]
    }

    DataTemplate x:key="TargetVersionCell" [ DataType = SelectedTargetRowViewModel ] {
        TextBlock [ Text = $TargetVersion, Style = @Code, Foreground = @Fg1 ]
    }

    DataTemplate x:key="TargetSelectedCell" [ DataType = SelectedTargetRowViewModel ] {
        TextBlock [ Text = $SelectedLabel, Style = @Code, Foreground = @Fg2 ]
    }

    // Rollout status.
    DataTemplate x:key="RolloutHiveCell" [ DataType = RolloutRowViewModel ] {
        TextBlock [ Text = $HiveLabel, Foreground = @Fg0 ]
    }

    DataTemplate x:key="RolloutEnvironmentCell" [ DataType = RolloutRowViewModel ] {
        TextBlock [ Text = $Environment, Style = @Code, Foreground = @Fg1 ]
    }

    DataTemplate x:key="RolloutTargetCell" [ DataType = RolloutRowViewModel ] {
        TextBlock [ Text = $TargetLabel, Style = @Code, Foreground = @Fg1 ]
    }

    DataTemplate x:key="RolloutRunningCell" [ DataType = RolloutRowViewModel ] {
        TextBlock [ Text = $RunningLabel, Style = @Code, Foreground = @Fg2, TextWrapping = Wrap ]
    }

    // Adoption ledger.
    DataTemplate x:key="LedgerWhenCell" [ DataType = AdoptionLedgerRowViewModel ] {
        TextBlock [ Text = $WhenLabel, Style = @Code, Foreground = @Fg2, VerticalAlignment = Center ]
    }

    DataTemplate x:key="LedgerHiveCell" [ DataType = AdoptionLedgerRowViewModel ] {
        Button [ Variant = Ghost, Command = $OpenHiveCommand, HorizontalAlignment = Left ] {
            TextBlock [ Text = $HiveLabel ]
        }
    }

    DataTemplate x:key="LedgerActionCell" [ DataType = AdoptionLedgerRowViewModel ] {
        TextBlock [ Text = $ActionLabel, Foreground = @Fg0, VerticalAlignment = Center ]
    }

    DataTemplate x:key="LedgerVersionCell" [ DataType = AdoptionLedgerRowViewModel ] {
        TextBlock [ Text = $Version, Style = @Code, Foreground = @Fg1, VerticalAlignment = Center ]
    }

    // Edit a rule.
    DataTemplate [ DataType = PolicyEditDialogViewModel ] {
        StackPanel [ Orientation = Vertical, Margin = (0,4,0,0) ] {
            TextBlock [ Text = $TargetLabel, Style = @UiLabel, Foreground = @Fg0 ]
            TextBlock [ Text = $ScopeLabel, Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,12) ]
            TextBlock [ Text = "Channels", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            StackPanel [ Orientation = Horizontal, Margin = (0,0,0,4) ] {
                Checkbox [ IsChecked = $Stable, VerticalAlignment = Center, Margin = (0,0,8,0) ]
                TextBlock [ Text = "Stable", Foreground = @Fg0, VerticalAlignment = Center, Margin = (0,0,16,0) ]
                Checkbox [ IsChecked = $EarlyAccess, VerticalAlignment = Center, Margin = (0,0,8,0) ]
                TextBlock [ Text = "Early access", Foreground = @Fg0, VerticalAlignment = Center ]
            }
            TextBlock [ Text = "Leave both unticked for no channel limit.", Style = @UiCaption, Foreground = @Fg2,
                        TextWrapping = Wrap, Margin = (0,0,0,12) ]
            TextBlock [ Text = "Minimum version (blank for none)", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            TextBox [ UsesNativeInput = true, Text = $MinVersion, Placeholder = "e.g. 4.1.0", Margin = (0,0,0,12) ]
            StackPanel [ Orientation = Horizontal, Margin = (0,0,0,8) ] {
                Checkbox [ IsChecked = $IsHeld, VerticalAlignment = Center, Margin = (0,0,8,0) ]
                TextBlock [ Text = "Hold all adoption (change freeze)", Foreground = @Fg0, VerticalAlignment = Center ]
            }
            StackPanel [ Orientation = Vertical, Visibility = $IsHeld << ToVisibility ] {
                TextBlock [ Text = "Reason for the hold", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                TextBox [ UsesNativeInput = true, Text = $HoldReason, Margin = (0,0,0,12) ]
            }
            TextBlock [ Text = "Hives receive the updated offers on their next check-in.", Style = @UiCaption,
                        Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,0,0,12) ]
            TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,12),
                        Visibility = $ErrorText << ToVisibility ]
            StackPanel [ Orientation = Horizontal, HorizontalAlignment = Right ] {
                Button [ Variant = Secondary, Command = $CancelCommand, Margin = (0,0,8,0) ] {
                    TextBlock [ Text = "Cancel" ]
                }
                Button [ Variant = Primary, Command = $ConfirmCommand ] {
                    TextBlock [ Text = "Save policy" ]
                }
            }
        }
    }

    // Gate a version for a tenant.
    DataTemplate [ DataType = GateDialogViewModel ] {
        StackPanel [ Orientation = Vertical, Margin = (0,4,0,0) ] {
            TextBlock [ Text = "Allows the tenant's hives to adopt the version, subject to the tenant's policy rules.",
                        TextWrapping = Wrap, Foreground = @Fg2, Margin = (0,0,0,12) ]
            TextBlock [ Text = "Tenant", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            ComboBox [ ItemsSource = $Tenants, SelectedItem = $SelectedTenant, Placeholder = "Choose tenant",
                       HorizontalAlignment = Stretch, Margin = (0,0,0,12) ]
            TextBlock [ Text = "Version", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            ComboBox [ ItemsSource = $Versions, SelectedItem = $SelectedVersion, Placeholder = "Choose version",
                       HorizontalAlignment = Stretch, Margin = (0,0,0,12) ]
            TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,12),
                        Visibility = $ErrorText << ToVisibility ]
            StackPanel [ Orientation = Horizontal, HorizontalAlignment = Right ] {
                Button [ Variant = Secondary, Command = $CancelCommand, Margin = (0,0,8,0) ] {
                    TextBlock [ Text = "Cancel" ]
                }
                Button [ Variant = Primary, Command = $ConfirmCommand ] {
                    TextBlock [ Text = "Gate version" ]
                }
            }
        }
    }
}
