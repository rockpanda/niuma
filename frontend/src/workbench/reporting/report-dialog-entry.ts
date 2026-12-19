import { h, render } from 'vue'
import ReportDialog, { type ReportDialogModel } from './ReportDialog.vue'
export const renderReportDialog = (target:HTMLElement,model:ReportDialogModel) => render(h(ReportDialog,{model}),target)
