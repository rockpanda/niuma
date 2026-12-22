import { h, render } from 'vue'
import type { CatalogModel } from './types'
import Lists from './Lists.vue'
import Projects from './Projects.vue'
import Project from './Project.vue'
import BoardToolbar from './BoardToolbar.vue'
import ProjectForm from './ProjectForm.vue'
import CatalogConfirmation from './CatalogConfirmation.vue'

export function renderCatalog(target:HTMLElement,model:CatalogModel) {
  switch(model.kind){
    case 'lists': return render(h(Lists,{model}),target)
    case 'projects': return render(h(Projects,{model}),target)
    case 'project': return render(h(Project,{model}),target)
    case 'board-toolbar': return render(h(BoardToolbar,{model}),target)
    case 'project-form': return render(h(ProjectForm,{model}),target)
    case 'list-archive':
    case 'list-transfer':
    case 'project-delete': return render(h(CatalogConfirmation,{model}),target)
  }
}
export function unmountCatalog(target:HTMLElement){ render(null,target) }
