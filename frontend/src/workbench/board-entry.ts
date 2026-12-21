import { h, render } from 'vue'
import BoardGrid from './BoardGrid.vue'
import type { BoardModel } from './board-types'

export function renderBoardGrid(target: HTMLElement, model: BoardModel) {
  render(h(BoardGrid, model), target)
}

export function unmountBoardGrid(target: HTMLElement) {
  render(null, target)
}

export { renderWorkbenchCore, unmountWorkbenchCore, renderWorkbenchTaskCard, renderWorkbenchTaskEditor, renderWorkbenchCoreDialog, renderWorkbenchNavigation } from "./core/entry"

export * from "./organizer/entry"
export * from "./catalog/entry"
export * from "./intake/entry"

export * from "./planning/entry"
export * from "./reporting/entry"

export { mountOriginalWorkbenchShell } from "./boot"

export * from "./collaboration/entry"

export * from "./task-extras/entry"
export * from "./settings/entry"

export * from "./operations/entry"

// The formal compatibility shell and the routed app share this source module.
export { requestWorkspaceJson, workspaceApiUrl } from '../api/transport'

export { formalNavModules, formalNavItem } from '../workspace-navigation'

export { createWorkspaceRefreshQueue, subscribeWorkspaceEvents } from '../api/workspace-live'
export { buildTaskListGroups, taskListMatches, taskListPage } from './core/task-list-model'
export { projectClassicWorkspace, classicLegacyPreferences } from './workspace-projection'

export { taskCommands, classicTaskInput, classicTaskSave, classicTaskRef } from '../api/task-commands'
export { placeWorkspacePicker } from '../components/picker-placement'
export { taskOnCalendarDay, taskInToday, taskInUpcoming, completedInTaskScope, taskInWorkspaceScope } from '../composables/task-scope'
export { summarizeCompleted, buildCompletedArchive } from './core/completed-model'
export { installVueNativePickers } from './controls/native-picker'

export { catalogOverviewModel, projectTaskSlices, boardTaskScope, groupBoardTasks } from './catalog/project-model'

export { intakeDay, intakeMonth, archiveMonthLabel, archiveMonths, groupIntakeRows } from '../composables/intake-archive'

export { materialPage } from './reporting/material-model'

export { calendarInterval, placeCalendarIntervals, calendarRuleMatches } from './planning/schedule-model'

export { emptyFilter, presetFilters, filterEntries, resolveFilter, filterFormModel, filterWrite } from './planning/filter-model'

export { reportCommands, reportBodyNotice } from '../api/report-commands'

export { taskRepeatOptions, taskReminderOptions } from './core/task-extras-model'

export { stageAttachment, discardAttachment, attachmentDownloadPath } from '../api/attachment-commands'
