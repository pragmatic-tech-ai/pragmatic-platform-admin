// TemplatesModule - the Hive Templates section as a ShellModule. One
// capability (rail entry) backed by TemplatesSectionService, which presents the
// template library, a template's detail, and the sources surface in the shell's
// content region; the section's views merge in from TemplatesResources.

import TemplatesSectionService from "./templates-section-service.js"
import TemplatesResources from "./templates.resources.mu.js"

shell module TemplatesModule [ Name = "Templates" ] {
    .services: {
        TemplatesSectionService
    }

    Capability [ Name = "Templates", Icon = @TemplatesIcon, ServiceKey = TemplatesSectionService ]

    resources: {
        merge TemplatesResources
    }
}
