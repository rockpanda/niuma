import { h, render } from 'vue'
import PersonalSettings from './PersonalSettings.vue'
import TaskTagSettings from './TaskTagSettings.vue'
import PrivateSettings from './PrivateSettings.vue'
import WechatReminderSettings from './WechatReminderSettings.vue'
import ModelSettings from './ReportModelSettings.vue'
import ImConnectionsSettings from './ImConnectionsSettings.vue'
import HarnessSettings from './HarnessSettings.vue'
import type { PersonalSettingsModel, TaskTagSettingsModel, HarnessSettingsModel, PrivateSettingsModel, WechatReminderSettingsModel, ReportModelSettingsModel, ImConnectionsSettingsModel } from './types'
export function mountPersonalSettings(target: HTMLElement, model: PersonalSettingsModel) { render(h(PersonalSettings, { model }), target) }
export function mountTaskTagSettings(target: HTMLElement, model: TaskTagSettingsModel) { render(h(TaskTagSettings, { model }), target) }
export function mountHarnessSettings(target: HTMLElement, model: HarnessSettingsModel) { render(h(HarnessSettings, { model }), target) }
export function mountPrivateSettings(target: HTMLElement, model: PrivateSettingsModel) { render(h(PrivateSettings, { model }), target) }
export function mountWechatReminderSettings(target: HTMLElement, model: WechatReminderSettingsModel) { render(h(WechatReminderSettings, { model }), target) }
export function mountReportModelSettings(target: HTMLElement, model: ReportModelSettingsModel) { render(h(ModelSettings, { model }), target) }
export function mountImConnectionsSettings(target: HTMLElement, model: ImConnectionsSettingsModel) { render(h(ImConnectionsSettings, { model }), target) }
export function unmountPersonalSettings(target: HTMLElement) { render(null, target) }
export const unmountTaskTagSettings = unmountPersonalSettings
