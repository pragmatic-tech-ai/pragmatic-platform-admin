// releases.resources.mu - the Registry & Releases section's views.
//
// ReleasesPageViewModel (the list) and ReleaseDetailPageViewModel are
// presented full-width in the shell's content region, matched implicitly by
// type. Where a version runs is observed (reported by hives), read-only.
// Versions come from the release registry (Refresh from registry); a registry
// release's detail adds its provenance and images. Withdraw uses the shared
// name-to-confirm dialog (shell resources) with a reason.
//
// The releases table is a DataGrid (resizable columns); its richer cells use
// keyed cell templates. The detail's small lists use keyed row templates set
// as the ListBox's ItemTemplate (a ListBox resolves implicit templates only
// for MuralBase items) and the shared PortalTable ListBox template.

import ReleasesPageViewModel from "./releases-page-view-model.js"
import ReleaseRowViewModel from "./releases-page-view-model.js"
import ReleaseDetailPageViewModel from "./release-detail-page-view-model.js"
import ReleaseAdoptionRowViewModel from "./release-detail-page-view-model.js"
import ReleaseImageRowViewModel from "./release-detail-page-view-model.js"
import ReleaseSiblingCommitRowViewModel from "./release-detail-page-view-model.js"

resources ReleasesResources {
    DataTemplate [ DataType = ReleasesPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            DockPanel [ DockPanel.Dock = Top, Margin = (0,0,0,16) ] {
                Button [ DockPanel.Dock = Right, Variant = Primary, Command = $RefreshFromRegistryCommand, VerticalAlignment = Top ] {
                    TextBlock [ Text = "Refresh from registry" ]
                }
                StackPanel [ Orientation = Vertical ] {
                    TextBlock [ Text = "Registry & Releases", Style = @H3, Foreground = @Fg0 ]
                    TextBlock [ Text = "Signed releases from the release registry. Hives are offered these; tenants choose when to adopt.",
                                Style = @Body, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,4,0,0) ]
                    TextBlock [ Text = $DeniedReason, Style = @UiCaption, Foreground = @StateWarningInk, Margin = (0,4,0,0),
                                Visibility = $DeniedReason << ToVisibility ]
                    TextBlock [ Text = $RefreshResultText, Style = @UiCaption, Foreground = @Fg1, Margin = (0,4,0,0),
                                Visibility = $RefreshResultText << ToVisibility ]
                    TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,4,0,0),
                                Visibility = $CommandErrorText << ToVisibility ]
                }
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Loading versions...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = "No versions yet. Refresh from registry to import and verify the signed releases. Nothing is pushed: tenants adopt when they choose.",
                        Foreground = @Fg2, TextWrapping = Wrap, Visibility = $IsEmpty << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

            // The releases table: a DataGrid drives header + rows from one
            // column model, so columns align and each header boundary carries a
            // drag gripper to resize the pair. The page's ScrollViewer scrolls
            // header and rows together.
            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $Rows ] {
                    Columns {
                        DataGridTemplateColumn [ Header = "Version",             MinWidth = 120, CellTemplate = @ReleaseVersionCell ]
                        DataGridTextColumn     [ Header = "Channel",             MinWidth = 80,  BindingPath = "ChannelLabel" ]
                        DataGridTextColumn     [ Header = "Verification",        MinWidth = 100, BindingPath = "VerificationLabel" ]
                        DataGridTextColumn     [ Header = "Signature",           MinWidth = 100, BindingPath = "SignatureLabel" ]
                        DataGridTextColumn     [ Header = "Status",              MinWidth = 80,  BindingPath = "StatusLabel" ]
                        DataGridTemplateColumn [ Header = "Published",           MinWidth = 100, CellTemplate = @ReleasePublishedCell ]
                        DataGridTemplateColumn [ Header = "Adoption (observed)", MinWidth = 120, CellTemplate = @ReleaseAdoptionCell ]
                        DataGridTemplateColumn [ Header = "Image",               MinWidth = 120, CellTemplate = @ReleaseImageCell ]
                    }
                }
            }
        }
    }

    // Cell templates for the releases DataGrid's template columns. The plain
    // @Fg1 text columns (Channel, Verification, Signature, Status) are
    // DataGridTextColumns bound by field; these four carry a command button or
    // a monospace / trimmed cell, so they render through a template. The
    // cell's DataContext is the ReleaseRowViewModel.

    // The version opens its detail (a Ghost link button).
    DataTemplate x:key="ReleaseVersionCell" [ DataType = ReleaseRowViewModel ] {
        Button [ Variant = Ghost, Command = $OpenCommand, HorizontalAlignment = Left ] {
            TextBlock [ Text = $Version, Style = @UiLabel ]
        }
    }

    DataTemplate x:key="ReleasePublishedCell" [ DataType = ReleaseRowViewModel ] {
        TextBlock [ Text = $PublishedLabel, Style = @Code, Foreground = @Fg2, VerticalAlignment = Center ]
    }

    DataTemplate x:key="ReleaseAdoptionCell" [ DataType = ReleaseRowViewModel ] {
        TextBlock [ Text = $AdoptionLabel, Foreground = @Fg1, VerticalAlignment = Center, TextTrimming = CharacterEllipsis ]
    }

    // A by-digest reference has no break point: one line, ellipsed, the full reference on hover.
    DataTemplate x:key="ReleaseImageCell" [ DataType = ReleaseRowViewModel ] {
        TextBlock [ Text = $Image, Style = @Code, Foreground = @Fg2, VerticalAlignment = Center,
                    TextTrimming = CharacterEllipsis, ToolTipService.ToolTip = $Image ]
    }

    DataTemplate [ DataType = ReleaseDetailPageViewModel ] {
        DockPanel [ Margin = (24,20,24,20) ] {
            // Page header: back, the version, Withdraw / Restore.
            DockPanel [ DockPanel.Dock = Top, Margin = (0,0,0,16) ] {
                Button [ DockPanel.Dock = Right, Variant = Secondary, Command = $RestoreCommand, VerticalAlignment = Top,
                         Visibility = $IsWithdrawn << ToVisibility ] {
                    TextBlock [ Text = "Restore version" ]
                }
                Button [ DockPanel.Dock = Right, Variant = Danger, Command = $WithdrawCommand, VerticalAlignment = Top,
                         Visibility = $IsPublished << ToVisibility ] {
                    TextBlock [ Text = "Withdraw version" ]
                }
                StackPanel [ Orientation = Vertical ] {
                    Button [ Variant = Ghost, Command = $BackCommand, HorizontalAlignment = Left, Margin = (0,0,0,8) ] {
                        TextBlock [ Text = "Back" ]
                    }
                    TextBlock [ Text = $Version, Style = @H3, Foreground = @Fg0 ]
                    StackPanel [ Orientation = Horizontal, Margin = (0,4,0,0) ] {
                        TextBlock [ Text = $StatusLabel, Foreground = @Fg1, Margin = (0,0,12,0) ]
                        TextBlock [ Text = $ChannelLabel, Foreground = @Fg1, Margin = (0,0,12,0) ]
                        TextBlock [ Text = $PublishedLabel, Style = @Code, Foreground = @Fg2 ]
                    }
                    TextBlock [ Text = $DeniedReason, Style = @UiCaption, Foreground = @StateWarningInk, Margin = (0,4,0,0),
                                Visibility = $DeniedReason << ToVisibility ]
                    TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,4,0,0),
                                Visibility = $CommandErrorText << ToVisibility ]
                }
            }

            TextBlock [ DockPanel.Dock = Top, Text = "Loading the version...", Foreground = @Fg2,
                        Visibility = $IsLoading << ToVisibility ]
            TextBlock [ DockPanel.Dock = Top, Text = $ErrorText, Foreground = @StateDangerInk,
                        TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

            ScrollViewer [ HorizontalScrollEnabled = false, Visibility = $IsPopulated << ToVisibility ] {
                StackPanel [ Orientation = Vertical ] {
                    Border [ Fill = @StateWarningSoft, Padding = (12,10,12,10), Margin = (0,0,0,16),
                             Visibility = $IsWithdrawn << ToVisibility ] {
                        TextBlock [ Text = $WithdrawnText, Foreground = @StateWarningInk, TextWrapping = Wrap ]
                    }

                    // The manifest and its signature.
                    TextBlock [ Text = "Manifest", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,16) ] {
                        // The image on its own line: a by-digest reference is long and unbreakable.
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "Image", Style = @UiCaption, Foreground = @Fg2 ]
                            TextBlock [ Text = $Image, Style = @Code, Foreground = @Fg0, TextWrapping = Wrap, Margin = (0,0,0,8) ]
                            Grid {
                                ColumnDefinitions {
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                }
                                StackPanel [ Grid.Column = 0, Orientation = Vertical ] {
                                    TextBlock [ Text = "Digest", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $DigestLabel, Style = @Code, Foreground = @Fg0 ]
                                }
                                StackPanel [ Grid.Column = 1, Orientation = Vertical ] {
                                    TextBlock [ Text = "Signature", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $SignatureLabel, Foreground = @Fg0 ]
                                }
                            }
                        }
                    }

                    // A registry release's provenance; a local manifest has none.
                    // A commit or digest shows short, the full value on hover.
                    StackPanel [ Orientation = Vertical, Visibility = $HasRelease << ToVisibility ] {
                        TextBlock [ Text = "Release", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                        Border [ Fill = @StateDangerSoft, Padding = (12,10,12,10), Margin = (0,0,0,16),
                                 Visibility = $IsRejected << ToVisibility ] {
                            StackPanel [ Orientation = Vertical ] {
                                TextBlock [ Text = "Rejected on import: nothing about it is trusted, it records no image and it cannot be gated.", Foreground = @StateDangerInk, TextWrapping = Wrap ]
                                TextBlock [ Text = $RejectedReason, Style = @Code, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,4,0,0) ]
                            }
                        }
                        // Build provenance: only a verified release's is trusted (and present).
                        Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,16),
                                 Visibility = $IsVerified << ToVisibility ] {
                            Grid {
                                ColumnDefinitions {
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                }
                                StackPanel [ Grid.Column = 0, Orientation = Vertical ] {
                                    TextBlock [ Text = "Verification", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $VerificationLabel, Foreground = @Fg0 ]
                                }
                                StackPanel [ Grid.Column = 1, Orientation = Vertical ] {
                                    TextBlock [ Text = "Built", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $BuiltAtLabel, Style = @Code, Foreground = @Fg0 ]
                                }
                                StackPanel [ Grid.Column = 2, Orientation = Vertical ] {
                                    TextBlock [ Text = "Server commit", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $ServerCommitShort, Style = @Code, Foreground = @Fg0,
                                                ToolTipService.ToolTip = $ServerCommit ]
                                }
                                StackPanel [ Grid.Column = 3, Orientation = Vertical ] {
                                    TextBlock [ Text = "Signer key", Style = @UiCaption, Foreground = @Fg2 ]
                                    TextBlock [ Text = $SigningKeyId, Style = @Code, Foreground = @Fg0 ]
                                }
                            }
                        }

                        StackPanel [ Orientation = Vertical, Visibility = $HasImages << ToVisibility ] {
                            TextBlock [ Text = "Images", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                            Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,16) ] {
                                DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $ImageRows ] {
                                    Columns {
                                        DataGridTemplateColumn [ Header = "Component",  MinWidth = 120, CellTemplate = @ReleaseImageAppCell ]
                                        DataGridTemplateColumn [ Header = "Digest",     MinWidth = 100, CellTemplate = @ReleaseImageDigestCell ]
                                        DataGridTemplateColumn [ Header = "Repository", MinWidth = 140, CellTemplate = @ReleaseImageRepositoryCell ]
                                    }
                                }
                            }
                        }

                        StackPanel [ Orientation = Vertical, Visibility = $HasSiblingCommits << ToVisibility ] {
                            TextBlock [ Text = "Sibling commits", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                            Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,16) ] {
                                DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $SiblingCommitRows ] {
                                    Columns {
                                        DataGridTemplateColumn [ Header = "Repository", MinWidth = 120, CellTemplate = @ReleaseSiblingRepoCell ]
                                        DataGridTemplateColumn [ Header = "Commit",     MinWidth = 100, CellTemplate = @ReleaseSiblingCommitCell ]
                                    }
                                }
                            }
                        }
                    }

                    // What's new, as tenants see it.
                    TextBlock [ Text = "What's new", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,6) ]
                    Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10), Margin = (0,0,0,16) ] {
                        TextBlock [ Text = $NotesLabel, Foreground = @Fg0, TextWrapping = Wrap ]
                    }

                    // Where it runs: reported by hives on check-in, read-only.
                    StackPanel [ Orientation = Horizontal, Margin = (0,0,0,6) ] {
                        TextBlock [ Text = "Where it runs", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,8,0) ]
                        TextBlock [ Text = "Observed - read-only", Style = @UiCaption, Foreground = @Fg2, VerticalAlignment = Center ]
                    }
                    Border [ Fill = @Bg1, Stroke = Pen [ Brush = @Border ], Padding = (12,10,12,10) ] {
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "No environment runs this version yet.", Foreground = @Fg2,
                                        Visibility = $HasNoAdoption << ToVisibility ]
                            DataGrid [ HorizontalAlignment = Stretch, ItemsSource = $AdoptionRows,
                                       Visibility = $HasAdoption << ToVisibility ] {
                                Columns {
                                    DataGridTemplateColumn [ Header = "Hive",        MinWidth = 100, CellTemplate = @ReleaseAdoptionHiveCell ]
                                    DataGridTextColumn     [ Header = "Client / tenant", MinWidth = 100, BindingPath = "OwnerLabel" ]
                                    DataGridTemplateColumn [ Header = "Environment", MinWidth = 100, CellTemplate = @ReleaseAdoptionEnvironmentCell ]
                                    DataGridTextColumn     [ Header = "State",       MinWidth = 80,  BindingPath = "ReadyLabel" ]
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Cell templates for the release-detail DataGrids' template columns. Cells
    // with a non-@Fg1 foreground, a monospace style, a tooltip or wrapping render
    // through a template; the DataContext is the row view model.

    // Adoption: hive name (primary foreground).
    DataTemplate x:key="ReleaseAdoptionHiveCell" [ DataType = ReleaseAdoptionRowViewModel ] {
        TextBlock [ Text = $HiveName, Foreground = @Fg0 ]
    }

    // Adoption: environment (monospace).
    DataTemplate x:key="ReleaseAdoptionEnvironmentCell" [ DataType = ReleaseAdoptionRowViewModel ] {
        TextBlock [ Text = $Environment, Style = @Code, Foreground = @Fg1 ]
    }

    // Image: app (monospace, primary foreground).
    DataTemplate x:key="ReleaseImageAppCell" [ DataType = ReleaseImageRowViewModel ] {
        TextBlock [ Text = $App, Style = @Code, Foreground = @Fg0 ]
    }

    // Image: short digest (full on hover).
    DataTemplate x:key="ReleaseImageDigestCell" [ DataType = ReleaseImageRowViewModel ] {
        TextBlock [ Text = $DigestLabel, Style = @Code, Foreground = @Fg1, ToolTipService.ToolTip = $Digest ]
    }

    // Image: repository (monospace, muted, wrapping).
    DataTemplate x:key="ReleaseImageRepositoryCell" [ DataType = ReleaseImageRowViewModel ] {
        TextBlock [ Text = $Repository, Style = @Code, Foreground = @Fg2, TextWrapping = Wrap ]
    }

    // Sibling commit: repository (primary foreground).
    DataTemplate x:key="ReleaseSiblingRepoCell" [ DataType = ReleaseSiblingCommitRowViewModel ] {
        TextBlock [ Text = $Repo, Foreground = @Fg0 ]
    }

    // Sibling commit: short commit (full on hover).
    DataTemplate x:key="ReleaseSiblingCommitCell" [ DataType = ReleaseSiblingCommitRowViewModel ] {
        TextBlock [ Text = $CommitShort, Style = @Code, Foreground = @Fg1, ToolTipService.ToolTip = $Commit ]
    }
}
