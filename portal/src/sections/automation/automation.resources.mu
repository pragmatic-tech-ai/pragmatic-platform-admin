// automation.resources.mu - the Automation section's views.
//
// AutomationPageViewModel is presented full-width: the kill switch, the ticket
// and pending lifetimes, Save (which sends the whole policy document) and the
// problems a rejected save lists, then the action catalogue grouped by area.
// Each AutomationAreaGroupViewModel renders its actions; each action row shows
// its read-only ceiling, the `*` setting selector (Default plus the levels the
// ceiling admits) and an expandable list of per-principal overrides. Every list
// names its items panel and a keyed item template: in this Mural an
// ItemsControl without an explicit panel renders nothing.

import AutomationPageViewModel from "./automation-page-view-model.js"
import AutomationAreaGroupViewModel from "./automation-page-view-model.js"
import AutomationActionRowViewModel from "./automation-action-row-view-model.js"
import PrincipalOverrideViewModel from "./automation-action-row-view-model.js"
import KillSwitchConfirmDialogViewModel from "./kill-switch-confirm-dialog-view-model.js"

resources AutomationResources {
    // The vertical panel every list on the page stacks its items in.
    ItemsPanelTemplate x:key="AutomationListPanel" {
        StackPanel [ Orientation = Vertical ]
    }

    DataTemplate [ DataType = AutomationPageViewModel ] {
        ScrollViewer [ HorizontalScrollEnabled = false ] {
            StackPanel [ Orientation = Vertical, Margin = (24,20,24,20) ] {
                TextBlock [ Text = "Automation", Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = "How agents act in this console. Each action's ceiling is fixed; the setting lowers it (never above). The kill switch takes effect at once; settings and lifetimes when you save.",
                            Style = @Body, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,4,0,16) ]

                TextBlock [ Text = "Loading the automation policy...", Foreground = @Fg2, Visibility = $IsLoading << ToVisibility ]
                StackPanel [ Orientation = Vertical, Visibility = $IsError << ToVisibility ] {
                    TextBlock [ Text = "Could not load the automation policy.", Foreground = @StateDangerInk ]
                    TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap ]
                }

                StackPanel [ Orientation = Vertical, Visibility = $IsPopulated << ToVisibility ] {
                    // Kill switch.
                    Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,16) ] {
                        DockPanel {
                            Button [ DockPanel.Dock = Right, Variant = Secondary, Command = $ToggleEnabledCommand ] {
                                TextBlock [ Text = $ToggleLabel ]
                            }
                            StackPanel [ Orientation = Vertical ] {
                                TextBlock [ Text = "Automation enabled", Style = @UiLabel, Foreground = @Fg0 ]
                                TextBlock [ Text = $EnabledLabel, Style = @Code, Foreground = @Fg1 ]
                                TextBlock [ Text = "Off is the kill switch: every agent request is refused until re-enabled.",
                                            Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap ]
                            }
                        }
                    }

                    // Lifetimes.
                    Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,16) ] {
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "Lifetimes", Style = @UiLabel, Foreground = @Fg0, Margin = (0,0,0,8) ]
                            StackPanel [ Orientation = Horizontal, Margin = (0,0,0,8) ] {
                                TextBlock [ Text = "Approval ticket", Foreground = @Fg1, VerticalAlignment = Center, Width = 140 ]
                                TextBox [ UsesNativeInput = true, Text = $TicketLifetime.ValueText, Width = 80, Margin = (0,0,8,0) ]
                                ComboBox [ ItemsSource = $TicketLifetime.Units, SelectedItem = $TicketLifetime.SelectedUnitOption, Width = 120 ]
                            }
                            StackPanel [ Orientation = Horizontal ] {
                                TextBlock [ Text = "Pending approval", Foreground = @Fg1, VerticalAlignment = Center, Width = 140 ]
                                TextBox [ UsesNativeInput = true, Text = $PendingLifetime.ValueText, Width = 80, Margin = (0,0,8,0) ]
                                ComboBox [ ItemsSource = $PendingLifetime.Units, SelectedItem = $PendingLifetime.SelectedUnitOption, Width = 120 ]
                            }
                        }
                    }

                    DockPanel [ Margin = (0,0,0,8) ] {
                        Button [ DockPanel.Dock = Right, Variant = Primary, Command = $SaveCommand ] {
                            TextBlock [ Text = "Save" ]
                        }
                        TextBlock [ Text = $FooterLabel, Foreground = @Fg2, VerticalAlignment = Center,
                                    Visibility = $FooterLabel << ToVisibility ]
                    }
                    Border [ Fill = @StateDangerSoft, Padding = (12,10,12,10), Margin = (0,0,0,16), Visibility = $HasProblems << ToVisibility ] {
                        TextBlock [ Text = $ProblemsText, Foreground = @StateDangerInk, TextWrapping = Wrap ]
                    }
                    TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,8),
                                Visibility = $CommandErrorText << ToVisibility ]

                    ItemsControl [ ItemsSource = $Groups, ItemsPanel = @AutomationListPanel, ItemTemplate = @AutomationAreaGroupTemplate ]
                }
            }
        }
    }

    DataTemplate x:key="AutomationAreaGroupTemplate" [ DataType = AutomationAreaGroupViewModel ] {
        StackPanel [ Orientation = Vertical, Margin = (0,0,0,16) ] {
            TextBlock [ Text = $AreaLabel, Style = @UiLabel, Foreground = @Fg0, Margin = (0,0,0,6) ]
            ItemsControl [ ItemsSource = $Rows, ItemsPanel = @AutomationListPanel, ItemTemplate = @AutomationActionRowTemplate ]
        }
    }

    DataTemplate x:key="AutomationActionRowTemplate" [ DataType = AutomationActionRowViewModel ] {
        Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,8) ] {
            StackPanel [ Orientation = Vertical ] {
                DockPanel {
                    StackPanel [ DockPanel.Dock = Right, Orientation = Horizontal ] {
                        StackPanel [ Orientation = Vertical, Margin = (0,0,12,0) ] {
                            TextBlock [ Text = "Setting (all principals)", Style = @UiCaption, Foreground = @Fg2 ]
                            ComboBox [ ItemsSource = $SettingOptions, SelectedItem = $SelectedSetting, Width = 200 ]
                        }
                        Button [ Variant = Ghost, Command = $ToggleExpandCommand, VerticalAlignment = Bottom ] {
                            TextBlock [ Text = "Per-principal" ]
                        }
                    }
                    StackPanel [ Orientation = Vertical ] {
                        TextBlock [ Text = $Action, Style = @Code, Foreground = @Fg0 ]
                        TextBlock [ Text = $MethodPatternLabel, Style = @UiCaption, Foreground = @Fg2 ]
                        TextBlock [ Text = $CeilingLineLabel, Style = @UiCaption, Foreground = @Fg2 ]
                    }
                }
                StackPanel [ Orientation = Vertical, Margin = (0,10,0,0), Visibility = $IsExpanded << ToVisibility ] {
                    ItemsControl [ ItemsSource = $Overrides, ItemsPanel = @AutomationListPanel, ItemTemplate = @AutomationOverrideTemplate ]
                    Button [ Variant = Secondary, Command = $AddOverrideCommand, HorizontalAlignment = Left, Margin = (0,4,0,0) ] {
                        TextBlock [ Text = "Add principal override" ]
                    }
                }
            }
        }
    }

    DataTemplate x:key="AutomationOverrideTemplate" [ DataType = PrincipalOverrideViewModel ] {
        StackPanel [ Orientation = Horizontal, Margin = (0,0,0,6) ] {
            TextBox [ UsesNativeInput = true, Text = $Principal, Placeholder = "client id", Width = 220, Margin = (0,0,8,0) ]
            ComboBox [ ItemsSource = $LevelOptions, SelectedItem = $SelectedLevel, Width = 160, Margin = (0,0,8,0) ]
            Button [ Variant = Danger, Command = $RemoveCommand ] {
                TextBlock [ Text = "Remove" ]
            }
        }
    }

    DataTemplate [ DataType = KillSwitchConfirmDialogViewModel ] {
        StackPanel [ Orientation = Vertical, Margin = (0,4,0,0) ] {
            TextBlock [ Text = "Turn automation off? While it is off, every agent request to this console is refused until you re-enable it. Human operators are unaffected.",
                        TextWrapping = Wrap, Foreground = @Fg1, Margin = (0,0,0,12) ]
            TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,12),
                        Visibility = $ErrorText << ToVisibility ]
            StackPanel [ Orientation = Horizontal, HorizontalAlignment = Right ] {
                Button [ Variant = Secondary, Command = $CancelCommand, Margin = (0,0,8,0) ] {
                    TextBlock [ Text = "Keep it on" ]
                }
                Button [ Variant = Danger, Command = $ConfirmCommand ] {
                    TextBlock [ Text = "Turn off" ]
                }
            }
        }
    }
}
