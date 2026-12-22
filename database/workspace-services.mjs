import {recordModelRun} from './model-runs.mjs';
import {createWorkbenchModelSettings} from './workbench-model-settings.mjs';
import {createAttachmentService} from './attachment-service.mjs';
import {createBoardService} from './board-service.mjs';
import {createFilterService} from './filter-service.mjs';
import {createOrganizer} from './organizer-service.mjs';
import {createNotificationSettings} from './notification-settings.mjs';
import {createTaskReminderService} from './task-reminder-service.mjs';
import {createTaskService} from './task-service.mjs';
import {createCatalogService} from './catalog-service.mjs';
import {createReportService} from './report-service.mjs';
import {createIntakeService} from './intake-service.mjs';

// The same SQLite services and task identity rules are used by every entry.
export function createWorkspaceServices({db,clock,workbenchDirectory,frontendDirectory,workspaceDirectory}){
  const tasks=createTaskService(db,{clock}), catalog=createCatalogService(db,{clock}), reports=createReportService(db,{clock});
  const reminders=createTaskReminderService(db,tasks,{clock});
  const intake=createIntakeService(db,{clock});
  const organizer=createOrganizer(db,{tasks,catalog,clock}),filtersService=createFilterService(db,{clock});
  const board=createBoardService(db,{tasks,catalog,clock});
  const attachmentService=(workbenchDirectory||frontendDirectory)&&workspaceDirectory?createAttachmentService(db,{tasks,workspaceDirectory,clock}):null;
  const modelSettings=(workbenchDirectory||frontendDirectory)&&workspaceDirectory?createWorkbenchModelSettings(workspaceDirectory,{clock,record:event=>recordModelRun(db,event)}):null;
  const notificationSettings=(workbenchDirectory||frontendDirectory)?createNotificationSettings(db,{clock}):null;
  return {tasks,catalog,reports,reminders,intake,organizer,filtersService,board,
    attachmentService,modelSettings,notificationSettings};
}
