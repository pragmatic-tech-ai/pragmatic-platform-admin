// activity.resources.mu - the Activity section's views.
//
// ActivityPageViewModel (the audit log) and ActivityEntryPageViewModel are
// presented full-width in the shell's content region, matched implicitly by
// type. The audit log is read-only: no commands besides opening an entry.
//
// The table is a DataGrid with resizable columns; richer cells render through
// keyed cell templates.

import ActivityPageViewModel from "./activity-page-view-model.js"
import ActivityRowViewModel from "./activity-page-view-model.js"
import ActivityEntryPageViewModel from "./activity-entry-page-view-model.js"

resources ActivityResources {
    DataTemplate [ DataType = ActivityPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            StackPanel [ DockPanel.Dock = Top, Orientation = Vertical, Margin = (0,0,0,16) ] {
                TextBlock [ Text = "Activity", Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = "Every change made in Platform Admin: who did it, when, and whether the control plane accepted it.",
                            Style = @Body, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,4,0,0) ]
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Loading activity...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = "No activity recorded yet. Changes made in Platform Admin appear here.",
                        Foreground = @Fg2, TextWrapping = Wrap, Visibility = $IsEmpty << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

            // The audit-log table. A DataGrid drives header + rows from one
            // column model, so columns align and are resizable. The page's
            // ScrollViewer scrolls header and rows together.
            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $Rows ] {
                    Columns {
                        DataGridTemplateColumn [ Header = "When (UTC)", MinWidth = 120, CellTemplate = @ActivityWhenCell ]
                        DataGridTemplateColumn [ Header = "Action",     MinWidth = 120, CellTemplate = @ActivityActionCell ]
                        DataGridTextColumn     [ Header = "Operator",   MinWidth = 100, BindingPath = "Actor" ]
                        DataGridTextColumn     [ Header = "Outcome",    MinWidth = 80,  BindingPath = "OutcomeLabel" ]
                    }
                }
            }
        }
    }

    // Cell templates for the audit-log DataGrid's template columns. The plain
    // @Fg1 text columns (Operator, Outcome) are DataGridTextColumns bound by
    // field. The cell's DataContext is the ActivityRowViewModel.

    // When, monospace and muted.
    DataTemplate x:key="ActivityWhenCell" [ DataType = ActivityRowViewModel ] {
        TextBlock [ Text = $WhenLabel, Style = @Code, Foreground = @Fg2, VerticalAlignment = Center ]
    }

    // The action opens the entry's detail.
    DataTemplate x:key="ActivityActionCell" [ DataType = ActivityRowViewModel ] {
        Button [ Variant = Ghost, Command = $OpenCommand, HorizontalAlignment = Left ] {
            TextBlock [ Text = $ActionLabel, Style = @UiLabel ]
        }
    }

    DataTemplate [ DataType = ActivityEntryPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            StackPanel [ DockPanel.Dock = Top, Orientation = Vertical, Margin = (0,0,0,16) ] {
                Button [ Variant = Ghost, Command = $BackCommand, HorizontalAlignment = Left, Margin = (0,0,0,8) ] {
                    TextBlock [ Text = "Back" ]
                }
                TextBlock [ Text = $ActionLabel, Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = $OutcomeLabel, Foreground = @Fg1, Margin = (0,4,0,0) ]
            }

            Border [ DockPanel.Dock = Top, Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10) ] {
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
                    StackPanel [ Grid.Row = 0, Grid.Column = 0, Orientation = Vertical, Margin = (0,0,0,10) ] {
                        TextBlock [ Text = "Operator", Style = @UiCaption, Foreground = @Fg2 ]
                        TextBlock [ Text = $Actor, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 0, Grid.Column = 1, Orientation = Vertical, Margin = (0,0,0,10) ] {
                        TextBlock [ Text = "When (UTC)", Style = @UiCaption, Foreground = @Fg2 ]
                        TextBlock [ Text = $WhenLabel, Style = @Code, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 0, Grid.Column = 2, Orientation = Vertical, Margin = (0,0,0,10) ] {
                        TextBlock [ Text = "Response status", Style = @UiCaption, Foreground = @Fg2 ]
                        TextBlock [ Text = $StatusText, Style = @Code, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 1, Grid.Column = 0, Orientation = Vertical ] {
                        TextBlock [ Text = "Method", Style = @UiCaption, Foreground = @Fg2 ]
                        TextBlock [ Text = $Method, Style = @Code, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 1, Grid.Column = 1, Orientation = Vertical ] {
                        TextBlock [ Text = "Request", Style = @UiCaption, Foreground = @Fg2 ]
                        TextBlock [ Text = $Path, Style = @Code, Foreground = @Fg0, TextWrapping = Wrap ]
                    }
                }
            }

            // What the operation kept or skipped, when it says (e.g. a hive delete's retained objects).
            Border [ DockPanel.Dock = Top, Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,12,0,0),
                     Visibility = $HasNote << ToVisibility ] {
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = "Note", Style = @UiCaption, Foreground = @Fg2 ]
                    TextBlock [ Text = $Note, Foreground = @Fg0, TextWrapping = Wrap ]
                }
            }
        }
    }
}
