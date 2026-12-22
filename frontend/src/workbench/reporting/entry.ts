import { h, render } from 'vue'
import ReportsWorkspace from './ReportsWorkspace.vue'
import ReportEntryEditor from './ReportEntryEditor.vue'
import DailyReview from './DailyReview.vue'
import ReviewHistory from './ReviewHistory.vue'
import ProjectReview from './ProjectReview.vue'
import ProjectReviewEditor from './ProjectReviewEditor.vue'
import type {
  DailyReviewModel, ProjectReviewEditorModel, ProjectReviewModel,
  ReportEntryEditorModel, ReportModel, ReviewHistoryModel,
} from './types'
export const renderReports = (target:HTMLElement,model:ReportModel) => render(h(ReportsWorkspace,{model}),target)
export const renderReportEntryEditor = (target:HTMLElement,model:ReportEntryEditorModel) => render(h(ReportEntryEditor,{model}),target)
export const renderDailyReview = (target:HTMLElement,model:DailyReviewModel) => render(h(DailyReview,{model}),target)
export const renderReviewHistoryList = (target:HTMLElement,model:ReviewHistoryModel) => render(h(ReviewHistory,{model}),target)
export const renderProjectReview = (target:HTMLElement,model:ProjectReviewModel) => render(h(ProjectReview,{model}),target)
export const renderProjectReviewEditor = (target:HTMLElement,model:ProjectReviewEditorModel) => render(h(ProjectReviewEditor,{model}),target)
export const unmountReporting = (target:HTMLElement) => render(null,target)

export { renderReportDialog } from './report-dialog-entry'
