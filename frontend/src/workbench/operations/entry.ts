import {h,render} from 'vue'
import OperationsWorkspace from './OperationsWorkspace.vue'
type Model=InstanceType<typeof OperationsWorkspace>['$props']
export function renderOperations(target:HTMLElement,model:Model){render(h(OperationsWorkspace,model),target)}
export function unmountOperations(target:HTMLElement){render(null,target)}
