// approvals.resources.mu - the Approvals section's views.
//
// ApprovalsPageViewModel (the Supervised approval queue) and
// ApprovalDetailPageViewModel are presented full-width in the shell's content
// region, matched implicitly by type. Operators approve (one click, confirmed)
// or refuse (with a reason) from the list rows or a pending approval's detail;
// a status filter narrows the queue. The detail opened from an approval link
// loads by id (Loading, then the approval or its error). The two dialogs
// render inside the shell's dialog surface.

import ApprovalsPageViewModel from "./approvals-page-view-model.js"
import ApprovalRowViewModel from "./approvals-page-view-model.js"
import ApprovalDetailPageViewModel from "./approval-detail-page-view-model.js"
import GroupRowViewModel from "./group-row-view-model.js"
import GroupItemRowViewModel from "./group-item-row-view-model.js"
import GroupApprovalDetailPageViewModel from "./group-approval-detail-page-view-model.js"
import ApproveApprovalDialogViewModel from "./approve-approval-dialog-view-model.js"
import RefuseApprovalDialogViewModel from "./refuse-approval-dialog-view-model.js"

resources ApprovalsResources {
    // The vertical panel the group's ordered actions stack in.
    ItemsPanelTemplate x:key="GroupItemsPanel" {
        StackPanel [ Orientation = Vertical ]
    }

    DataTemplate [ DataType = ApprovalsPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            StackPanel [ DockPanel.Dock = Top, Orientation = Vertical, Margin = (0,0,0,16) ] {
                TextBlock [ Text = "Approvals", Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = "Supervised actions an agent has queued. Review the request, then approve or refuse it; the agent then runs its approved request once.",
                            Style = @Body, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,4,0,0) ]
            }

            StackPanel [ DockPanel.Dock = Top, Orientation = Horizontal, Margin = (0,0,0,12) ] {
                TextBlock [ Text = "Status", Style = @UiCaption, Foreground = @Fg2, VerticalAlignment = Center, Margin = (0,0,8,0) ]
                ComboBox [ ItemsSource = $StatusOptions, SelectedItem = $SelectedStatusOption, Width = 180 ]
            }

            TextBlock [ DockPanel.Dock = Top, Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap,
                        Margin = (0,0,0,8), Visibility = $CommandErrorText << ToVisibility ]

            TextBlock [ DockPanel.Dock = Top, Text = "Loading approvals...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = "No approvals match this filter. A Supervised action an agent queues appears here.",
                        Foreground = @Fg2, TextWrapping = Wrap, Visibility = $IsEmpty << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

            // Pending group approvals: one human decision over an ordered set of actions (opened for its detail).
            StackPanel [ DockPanel.Dock = Top, Orientation = Vertical, Margin = (0,0,0,16), Visibility = $HasGroups << ToVisibility ] {
                TextBlock [ Text = "Group approvals", Style = @UiLabel, Foreground = @Fg0, Margin = (0,0,0,4) ]
                TextBlock [ Text = "An agent queued these actions together. Open one to review its actions in order, then approve or refuse the whole group.",
                            Style = @Body, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,0,0,8) ]
                DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $GroupRows ] {
                    Columns {
                        DataGridTemplateColumn [ Header = "Group",          MinWidth = 160, CellTemplate = @GroupTitleCell ]
                        DataGridTextColumn     [ Header = "Submitted (UTC)", MinWidth = 140, BindingPath = "SubmittedLabel" ]
                        DataGridTextColumn     [ Header = "Expires (UTC)",  MinWidth = 140, BindingPath = "ExpiresLabel" ]
                        DataGridTextColumn     [ Header = "Status",         MinWidth = 90,  BindingPath = "StatusLabel" ]
                    }
                }
            }

            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $Rows ] {
                    Columns {
                        DataGridTemplateColumn [ Header = "Action",        MinWidth = 160, CellTemplate = @ApprovalActionCell ]
                        DataGridTextColumn     [ Header = "Request",       MinWidth = 220, BindingPath = "MethodPathLabel" ]
                        DataGridTextColumn     [ Header = "Submitted (UTC)", MinWidth = 140, BindingPath = "SubmittedLabel" ]
                        DataGridTextColumn     [ Header = "Expires (UTC)",  MinWidth = 140, BindingPath = "ExpiresLabel" ]
                        DataGridTextColumn     [ Header = "Status",        MinWidth = 90,  BindingPath = "StatusLabel" ]
                        DataGridTemplateColumn [ Header = "",              MinWidth = 180, CellTemplate = @ApprovalResolveCell ]
                    }
                }
            }
        }
    }

    // The action opens the approval's detail.
    DataTemplate x:key="ApprovalActionCell" [ DataType = ApprovalRowViewModel ] {
        Button [ Variant = Ghost, Command = $OpenCommand, HorizontalAlignment = Left ] {
            TextBlock [ Text = $ActionLabel, Style = @UiLabel ]
        }
    }

    // The group title opens the group's detail.
    DataTemplate x:key="GroupTitleCell" [ DataType = GroupRowViewModel ] {
        Button [ Variant = Ghost, Command = $OpenCommand, HorizontalAlignment = Left ] {
            TextBlock [ Text = $TitleLabel, Style = @UiLabel ]
        }
    }

    // One action of a group, in order: position, console, action, method and path, and the compact target / body summary.
    DataTemplate x:key="GroupItemRowTemplate" [ DataType = GroupItemRowViewModel ] {
        Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,8,12,8), Margin = (0,0,0,6) ] {
            StackPanel [ Orientation = Vertical ] {
                StackPanel [ Orientation = Horizontal ] {
                    TextBlock [ Text = $PositionLabel, Style = @UiLabel, Foreground = @Fg2, Margin = (0,0,10,0) ]
                    TextBlock [ Text = $ConsoleLabel, Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,10,0), VerticalAlignment = Center ]
                    TextBlock [ Text = $ActionLabel, Style = @UiLabel, Foreground = @Fg0 ]
                }
                TextBlock [ Text = $MethodPathLabel, Style = @Code, Foreground = @Fg0, TextWrapping = Wrap, Margin = (0,4,0,0) ]
                TextBlock [ Text = $SummaryLabel, Style = @Code, Foreground = @Fg1, TextWrapping = Wrap, Margin = (0,4,0,0) ]
            }
        }
    }

    DataTemplate [ DataType = GroupApprovalDetailPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            StackPanel [ DockPanel.Dock = Top, Orientation = Vertical, Margin = (0,0,0,16) ] {
                Button [ Variant = Ghost, Command = $BackCommand, HorizontalAlignment = Left, Margin = (0,0,0,8) ] {
                    TextBlock [ Text = "Back" ]
                }
                TextBlock [ Text = "Group approval", Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = $StatusLabel, Foreground = @Fg1, Margin = (0,4,0,0) ]
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Loading the group...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap,
                        Margin = (0,0,0,8), Visibility = $CommandErrorText << ToVisibility ]

            // Approve / Refuse the whole group while it is pending (resolvers only).
            StackPanel [ DockPanel.Dock = Top, Orientation = Horizontal, Margin = (0,0,0,12), Visibility = $ShowsDecision << ToVisibility ] {
                Button [ Variant = Primary, Command = $ApproveCommand, Margin = (0,0,8,0) ] {
                    TextBlock [ Text = "Approve group" ]
                }
                Button [ Variant = Danger, Command = $RefuseCommand ] {
                    TextBlock [ Text = "Refuse group" ]
                }
            }

            Border [ DockPanel.Dock = Top, Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,12),
                     Visibility = $IsPopulated << ToVisibility ] {
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = "Group id", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $GroupId, Style = @Code, Foreground = @Fg0, TextWrapping = Wrap, Margin = (0,0,0,10) ]
                    TextBlock [ Text = "Actions", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $ItemCountLabel, Foreground = @Fg0, Margin = (0,0,0,10) ]
                    TextBlock [ Text = "Submitted (UTC)", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $SubmittedLabel, Style = @Code, Foreground = @Fg0, Margin = (0,0,0,10) ]
                    TextBlock [ Text = "Expires (UTC)", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $ExpiresLabel, Style = @Code, Foreground = @Fg0 ]
                }
            }

            Border [ DockPanel.Dock = Top, Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,12),
                     Visibility = $IsResolved << ToVisibility ] {
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = "Resolved by", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $ResolvedByLabel, Foreground = @Fg0, Margin = (0,0,0,10) ]
                    TextBlock [ Text = "Resolved at (UTC)", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $ResolvedAtLabel, Style = @Code, Foreground = @Fg0 ]
                    TextBlock [ Text = "Reason", Style = @UiCaption, Foreground = @Fg2, Margin = (0,10,0,0), Visibility = $HasReason << ToVisibility ]
                    TextBlock [ Text = $ReasonLabel, Foreground = @Fg0, TextWrapping = Wrap, Visibility = $HasReason << ToVisibility ]
                }
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Actions, in the order they will run", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,6),
                        Visibility = $IsPopulated << ToVisibility ]
            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                ItemsControl [ ItemsSource = $Items, ItemsPanel = @GroupItemsPanel, ItemTemplate = @GroupItemRowTemplate ]
            }
        }
    }

    // Approve / Refuse, offered only while the approval is pending.
    DataTemplate x:key="ApprovalResolveCell" [ DataType = ApprovalRowViewModel ] {
        StackPanel [ Orientation = Horizontal, HorizontalAlignment = Right, Visibility = $IsPending << ToVisibility ] {
            Button [ Variant = Primary, Command = $ApproveCommand, Margin = (0,0,8,0) ] {
                TextBlock [ Text = "Approve" ]
            }
            Button [ Variant = Danger, Command = $RefuseCommand ] {
                TextBlock [ Text = "Refuse" ]
            }
        }
    }

    DataTemplate [ DataType = ApprovalDetailPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            StackPanel [ DockPanel.Dock = Top, Orientation = Vertical, Margin = (0,0,0,16) ] {
                Button [ Variant = Ghost, Command = $BackCommand, HorizontalAlignment = Left, Margin = (0,0,0,8) ] {
                    TextBlock [ Text = "Back" ]
                }
                TextBlock [ Text = $ActionLabel, Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = $StatusLabel, Foreground = @Fg1, Margin = (0,4,0,0) ]
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Loading the approval...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap,
                        Margin = (0,0,0,8), Visibility = $CommandErrorText << ToVisibility ]

            // Approve / Refuse while the approval is pending (resolvers only).
            StackPanel [ DockPanel.Dock = Top, Orientation = Horizontal, Margin = (0,0,0,12), Visibility = $ShowsDecision << ToVisibility ] {
                Button [ Variant = Primary, Command = $ApproveCommand, Margin = (0,0,8,0) ] {
                    TextBlock [ Text = "Approve" ]
                }
                Button [ Variant = Danger, Command = $RefuseCommand ] {
                    TextBlock [ Text = "Refuse" ]
                }
            }

            Border [ DockPanel.Dock = Top, Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10),
                     Visibility = $IsPopulated << ToVisibility ] {
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = "Request", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $MethodPathLabel, Style = @Code, Foreground = @Fg0, TextWrapping = Wrap, Margin = (0,0,0,10) ]
                    TextBlock [ Text = "Preview (secrets redacted)", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $Preview, Style = @Code, Foreground = @Fg0, TextWrapping = Wrap, Margin = (0,0,0,10) ]
                    TextBlock [ Text = "Submitted (UTC)", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $SubmittedLabel, Style = @Code, Foreground = @Fg0, Margin = (0,0,0,10) ]
                    TextBlock [ Text = "Expires (UTC)", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $ExpiresLabel, Style = @Code, Foreground = @Fg0 ]
                }
            }

            Border [ DockPanel.Dock = Top, Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,12,0,0),
                     Visibility = $IsResolved << ToVisibility ] {
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = "Resolved by", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $ResolvedByLabel, Foreground = @Fg0, Margin = (0,0,0,10) ]
                    TextBlock [ Text = "Resolved at (UTC)", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $ResolvedAtLabel, Style = @Code, Foreground = @Fg0 ]
                    TextBlock [ Text = "Reason", Style = @UiCaption, Foreground = @Fg2, Margin = (0,10,0,0), Visibility = $HasReason << ToVisibility ]
                    TextBlock [ Text = $ReasonLabel, Foreground = @Fg0, TextWrapping = Wrap, Visibility = $HasReason << ToVisibility ]
                }
            }
        }
    }

    DataTemplate [ DataType = ApproveApprovalDialogViewModel ] {
        StackPanel [ Orientation = Vertical, Margin = (0,4,0,0) ] {
            TextBlock [ Text = "Approve this request? The agent will then run its queued request exactly once.",
                        TextWrapping = Wrap, Foreground = @Fg1, Margin = (0,0,0,12) ]
            TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,12),
                        Visibility = $ErrorText << ToVisibility ]
            StackPanel [ Orientation = Horizontal, HorizontalAlignment = Right ] {
                Button [ Variant = Secondary, Command = $CancelCommand, Margin = (0,0,8,0) ] {
                    TextBlock [ Text = "Cancel" ]
                }
                Button [ Variant = Primary, Command = $ConfirmCommand ] {
                    TextBlock [ Text = "Approve" ]
                }
            }
        }
    }

    DataTemplate [ DataType = RefuseApprovalDialogViewModel ] {
        StackPanel [ Orientation = Vertical, Margin = (0,4,0,0) ] {
            TextBlock [ Text = "Give a reason for refusing this request (1-500 characters). The agent sees that it was refused.",
                        TextWrapping = Wrap, Foreground = @Fg2, Margin = (0,0,0,12) ]
            TextBlock [ Text = "Reason", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
            TextBox [ UsesNativeInput = true, Text = $Reason, Placeholder = "e.g. not during the release freeze", Margin = (0,0,0,12) ]
            TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,12),
                        Visibility = $ErrorText << ToVisibility ]
            StackPanel [ Orientation = Horizontal, HorizontalAlignment = Right ] {
                Button [ Variant = Secondary, Command = $CancelCommand, Margin = (0,0,8,0) ] {
                    TextBlock [ Text = "Cancel" ]
                }
                Button [ Variant = Danger, Command = $ConfirmCommand ] {
                    TextBlock [ Text = "Refuse" ]
                }
            }
        }
    }
}
