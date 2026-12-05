// AutomationModule - the Automation section as a ShellModule. One capability
// (rail entry) backed by AutomationSectionService, which presents the kill
// switch, the action catalogue (settings <= ceiling, per-principal overrides)
// and the lifetimes in the shell's content region; the section's views merge in
// from AutomationResources. The rail hides this section from a read-only
// operator (AutomationSectionService.RequiresOperator).

import AutomationSectionService from "./automation-section-service.js"
import AutomationResources from "./automation.resources.mu.js"

shell module AutomationModule [ Name = "Automation" ] {
    .services: {
        AutomationSectionService
    }

    Capability [ Name = "Automation", Icon = @AutomationIcon, ServiceKey = AutomationSectionService ]

    resources: {
        merge AutomationResources
    }
}
