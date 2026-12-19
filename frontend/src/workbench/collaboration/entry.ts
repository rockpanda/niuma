import { h, render } from 'vue'
import OwnerCollaboration from './OwnerCollaboration.vue'
import GuestRequests from "./GuestRequests.vue"
import OwnerDialog from "./OwnerDialog.vue"
import GuestAccess from "./GuestAccess.vue"

export interface OwnerCollaborationModel {
  steps: string[]
  error: string
  overview?: {
    feishu: boolean
    members: { id: string; label: string; active: boolean; feishuLinked: boolean }[]
    requests: { id: string; title: string; recipient: string; statusLabel: string; canGetLink: boolean; feishu: boolean }[]
  }
}

export function renderOwnerCollaboration(target: HTMLElement, model: OwnerCollaborationModel) {
  render(h(OwnerCollaboration, { model }), target)
}

export interface GuestRequest { id: string; title: string; detail: string; reply?: {text: string} }

export function renderGuestRequests(target: HTMLElement, requests: GuestRequest[], submit: (id: string, text: string, button: HTMLButtonElement) => void) {
  render(h(GuestRequests, { requests, submit }), target)
}

export type OwnerDialogModel =
  | { kind: 'link'; url: string; proof?: string }
  | { kind: 'invite' }
  | { kind: 'compose'; tasks: { id: string; title: string }[]; selected: string; ai: boolean }
  | { kind: 'confirm'; recipient: string; title: string; detail: string }
  | { kind: 'revoke'; person: string }
  | { kind: 'notify'; person: string }
  | { kind: 'result'; title: string; status: string; reply?: string; notified: boolean; canNotify: boolean; ai: boolean }

export function renderCollaborationDialog(target: HTMLElement, model: OwnerDialogModel) {
  render(h(OwnerDialog, { model }), target)
}

export function renderGuestAccess(target: HTMLElement) {
  target.replaceChildren()
  render(h(GuestAccess), target)
}
