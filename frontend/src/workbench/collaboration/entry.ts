import { h, render } from 'vue'
import OwnerCollaboration from './OwnerCollaboration.vue'
import GuestRequests from "./GuestRequests.vue"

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
