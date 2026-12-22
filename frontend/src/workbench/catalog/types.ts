import type { TaskCard } from "../core/types"
export type Pair = [string,string]
export interface Heading { title:string; summary?:string; glyph?:string; tone?:string }
interface Project { id:string; name:string; status:string; statusLabel:string; owner?:string; startDate?:string; dueDate?:string; summary?:string }
export interface Progress { done:number; total:number; percent:number }
export interface ProjectsModel { kind:'projects'; heading:Heading; filter:string; statuses:Pair[]; items:(Project & {progress:Progress; late:number; nextDate?:string; nextLabel?:string})[]; hasProjects:boolean; unassigned:number; metrics:Metric[]; detail?:MetricDetail }
export interface ProjectModel { kind:'project'; heading:Heading; item:Project; progress:Progress; showingAll:boolean; archived:{id:string;name:string}[]; metrics:Metric[]; detail?:MetricDetail; groups:TaskGroup[] }
export interface ListRow { id:string; name:string; color:string; deleted:boolean; date:string; open:number; done:number; controls:[string,string][] }
export interface ListsModel { kind:'lists'; heading:Heading; activeTab:string; tabs:Pair[]; layout:'cards'|'list'; rows:ListRow[] }
export interface BoardToolbarModel { kind:'board-toolbar'; heading:Heading; project:string; list:string; projects:Pair[]; lists:Pair[]; selectedProjectId:string; canMatch:boolean; notice:string; canAi:boolean; lane:string; lanes:{id:string;label:string;count:number}[] }
export interface ProjectFormModel { kind:'project-form'; item?: Omit<Project,'statusLabel'> & {aliases?:string}; statuses:Pair[] }
export type CatalogConfirmationModel =
  | {kind:'list-archive'|'project-delete'; name:string}
  | {kind:'list-transfer'; name:string; count:number; remove:boolean; targets:Pair[]}
export type CatalogModel=CatalogConfirmationModel|ProjectsModel|ProjectModel|ListsModel|BoardToolbarModel|ProjectFormModel
export interface Metric {label:string; value:string|number; glyph:string; tint:string; key:string; active:boolean}
export interface MetricDetail {title:string;total:number;pages:number;page:number;first:number;end:number;empty:string;rows:{id:string;task:TaskCard;projectId?:string;projectName?:string}[]}
export interface TaskGroup {title:string;empty:string;kind:'risk'|'milestones';total:number;more:boolean;expanded:boolean;rows:{id:string;title:string;caption:string;status:string;done:boolean;late:boolean}[]}
