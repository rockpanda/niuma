<script setup lang="ts">
import { computed } from 'vue'
import type { ReportModel } from './types'
import ReportEntry from './ReportEntry.vue'
import ReportCandidate from './ReportCandidate.vue'
import ReportingIcon from './ReportingIcon.vue'
import EmptyState from '../../components/EmptyState.vue'
import PageHeading from '../core/PageHeading.vue'
const props=defineProps<{model:ReportModel}>()
const label=computed(()=>props.model.kind==='week'?'周报':'日报')
const kinds=[['day','日报'],['week','周报']] as const
</script>
<template>
  <div class="reports-workspace" :class="{'report-split-workspace':model.sqlite}">
    <PageHeading title="日报 / 周报" glyph="report" tone="report" :summary="model.sqlite?'检查工作素材，整理报告草稿':''">
      <template v-if="model.sqlite" #default><button class="secondary" type="button" id="report-period-current">当前周期</button></template>
    </PageHeading>
    <div class="report-period-bar">
      <div class="report-period-fields">
        <label v-if="model.sqlite" class="report-filter-label"><span>报告类型</span><select id="report-type" aria-label="报告类型" :value="model.kind"><option v-for="[id,name] in kinds" :key="id" :value="id">{{ name }}</option></select></label>
        <div v-else class="control-segment report-type-switch" role="group" aria-label="报告类型">
          <button v-for="[id,name] in kinds" :key="id" type="button" :id="'report-type-'+id" :data-report-type="id" :aria-pressed="id===model.kind">{{ name }}</button>
        </div>
        <div class="report-period-field"><label v-if="model.sqlite" for="report-day">报告日期</label>
          <input type="date" :value="model.day" id="report-day" aria-label="报告日期" required :min="model.min" max="9999-12-24"
            :data-range-start="model.kind==='week'?model.start:undefined" :data-range-end="model.kind==='week'?model.end:undefined" :data-today-label="model.kind==='week'?'本周':undefined">
          <button v-if="!model.sqlite&&!model.isCurrent" type="button" class="secondary" id="report-period-current">回到{{ model.kind==='week'?'本周':'今天' }}</button>
        </div>
        <p v-if="model.sqlite||model.kind==='week'" class="report-period-range" aria-label="统计周期"><small v-if="model.sqlite">统计周期</small><strong><time :datetime="model.start">{{ model.start.replaceAll('-','/') }}</time><template v-if="model.kind==='week'"> 至 <time :datetime="model.end">{{ model.end.replaceAll('-','/') }}</time></template></strong></p>
      </div>
      <small id="report-hearing-summary" role="status">{{ model.hearingNotice }}</small>
      <p v-if="model.integrationNote" class="weekly-update-note" role="status">{{ model.integrationNote }}</p>
      <p v-if="model.updateNotice" class="weekly-update-note" role="status">{{ model.updateNotice }}</p>
    </div>
    <div v-if="!model.sqlite" class="weekly-toolbar">
      <nav class="report-workflow" aria-label="报告视图">
        <button type="button" id="report-write-step" :aria-current="model.writing?'step':'false'"><ReportingIcon name="edit"/>正文</button>
        <button type="button" id="report-review-step" :aria-current="!model.writing?'step':'false'"><ReportingIcon name="layers"/>工作素材</button>
      </nav>
      <div v-if="model.writing" class="report-actions weekly-actions" aria-label="报告操作">
        <button type="button" class="primary" id="report-week-generate" :disabled="model.generating||model.sqlite"><ReportingIcon name="spark"/><span>{{ model.generationLabel }}</span></button>
        <button class="secondary" type="button" id="report-week-send" :hidden="!model.hasText" :disabled="model.sqlite"><ReportingIcon name="chat"/>发到微信</button>
        <button class="primary" type="button" id="copy-report" :hidden="!model.hasText"><ReportingIcon name="copy"/>复制正文</button>
      </div>
    </div>
    <div :class="model.sqlite?'report-split-grid':'report-legacy-panels'">
    <section v-if="!model.writing||model.sqlite" class="report-review" aria-label="工作素材">
      <header class="report-section-head">
        <div><h2 class="visual-section-title"><span v-if="!model.sqlite" class="visual-mark visual-mark-section" data-visual-tone="report" aria-hidden="true"><ReportingIcon name="layers"/></span>{{ model.sqlite?'工作素材':'分类汇总' }}</h2>
          <div class="report-review-summary">
            <span><ReportingIcon name="layers"/><strong>{{ model.included }}</strong> 项纳入报告</span>
            <template v-if="model.tasks"><span class="report-overview-done"><ReportingIcon name="checkcircle"/><strong>{{ model.done }}</strong> 已完成</span><span><strong>{{ model.tasks-model.done }}</strong> 未完成</span></template>
            <span v-if="model.excluded"><strong>{{ model.excluded }}</strong> 已排除</span>
          </div>
        </div>
        <div class="report-actions"><button v-if="!model.sqlite" type="button" class="secondary" id="report-add"><ReportingIcon name="plus"/>添加补充</button>
          <button type="button" class="secondary" id="weekly-update" :disabled="model.updating"><ReportingIcon name="calendar"/>{{ model.updating?'正在更新…':'更新素材' }}</button>
          <button v-if="model.canSaveSupplement" type="button" class="secondary" id="report-confirm">保存补充到周报</button>
        </div>
      </header>
      <div v-if="model.group" class="report-review-layout" :class="{'report-review-single':model.categories.length===1}">
        <div v-if="model.categories.length>1" class="report-index" role="group" aria-label="报告分类">
          <button v-for="category in model.categories" :key="category.id" type="button" :id="'report-category-'+category.id" :data-report-group="category.id" :aria-pressed="category.id===model.group.id"><ReportingIcon :name="category.glyph"/><span>{{ category.title }}</span><strong>{{ category.count }}</strong></button>
        </div>
        <section class="report-category" :data-category="model.group.id" aria-labelledby="report-category-title">
          <header class="report-category-head"><h3 id="report-category-title" tabindex="-1"><ReportingIcon :name="model.group.glyph"/>{{ model.group.title }}</h3><span>{{ model.group.count }} 项</span></header>
          <ul><ReportEntry v-for="row in model.group.rows" :key="row.id" :row="row" :read-only="model.sqlite"/></ul>
          <footer v-if="model.group.pages>1" class="report-pagination"><span>第 {{ model.group.first+1 }}–{{ model.group.first+model.group.rows.length }} 项，共 {{ model.group.count }} 项</span>
            <div class="report-actions"><button class="secondary" type="button" :data-report-page="model.group.page-1" :disabled="model.group.page<=0"><ReportingIcon name="left"/>上一页</button><button class="secondary" type="button" :data-report-page="model.group.page+1" :disabled="model.group.page+1>=model.group.pages"><ReportingIcon name="right"/>下一页</button></div>
          </footer>
        </section>
      </div>
      <EmptyState v-else-if="!model.bodyReadOnly" title="本期暂无工作素材" detail="任务进展会自动汇总在这里。"/>
      <p v-else class="report-empty" role="status">{{ model.saveStatus }}</p>
    </section>
    <section v-if="model.writing||model.sqlite" class="report-writing weekly-editor" :aria-label="label+'正文'">
      <header v-if="model.sqlite" class="report-draft-heading"><h2>报告草稿</h2><span id="weekly-save-status" role="status">{{ model.saveStatus }}</span></header>
      <ReportCandidate v-if="model.candidate" :model="model.candidate"/>
      <label v-if="model.sqlite" for="report-text" class="report-draft-label">报告正文</label>
      <div class="report-body-update"><span id="report-body-notice" role="status">{{ model.bodyNotice }}</span><button type="button" class="secondary" id="report-body-undo" :hidden="!model.canUndo">撤回上次更新</button></div>
      <textarea id="report-text" aria-label="报告正文" :placeholder="model.sqlite?'整理本期工作内容…':'点击「生成'+label+'」，按模板整理'+(model.kind==='day'?'当日':'本周')+'工作。生成后可直接修改。'" rows="14" :value="model.text" :readonly="model.bodyReadOnly"/>
      <footer v-if="model.sqlite" class="report-draft-actions"><button class="secondary" id="report-week-generate" type="button" :disabled="model.bodyUpdateDisabled"><ReportingIcon name="spark"/><span>{{ model.generationLabel }}</span></button><button v-if="model.localDesktop" class="secondary" id="report-assist" type="button" :disabled="!model.hasText||model.bodyUpdateDisabled"><ReportingIcon name="spark"/>AI 写作</button><button class="secondary" id="copy-report" type="button" :disabled="!model.hasText">复制正文</button><button class="primary" id="report-save-draft" type="button" :disabled="model.bodyReadOnly||model.saveDisabled">保存草稿</button></footer>
      <footer v-else class="weekly-editor-foot"><span id="weekly-save-status" role="status">{{ model.hasText?'已自动保存':'待生成' }}</span></footer>
    </section>

    </div>
  </div>
</template>
