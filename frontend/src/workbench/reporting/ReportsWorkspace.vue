<script setup lang="ts">
import { computed } from 'vue'
import type { ReportModel } from './types'
import ReportEntry from './ReportEntry.vue'
import ReportingIcon from './ReportingIcon.vue'
const props=defineProps<{model:ReportModel}>()
const label=computed(()=>props.model.kind==='week'?'周报':'日报')
const kinds=[['day','日报'],['week','周报']] as const
</script>
<template>
  <div class="reports-workspace">
    <header class="page-heading"><div class="page-heading-identity"><span class="visual-mark visual-mark-module" data-visual-tone="report" aria-hidden="true"><ReportingIcon name="report"/></span><div class="page-heading-copy"><h1>日报 / 周报</h1></div></div></header>
    <div class="report-period-bar">
      <div class="report-period-fields">
        <div class="control-segment report-type-switch" role="group" aria-label="报告类型">
          <button v-for="[id,name] in kinds" :key="id" type="button" :id="'report-type-'+id" :data-report-type="id" :aria-pressed="id===model.kind">{{ name }}</button>
        </div>
        <div class="report-period-field">
          <input type="date" :value="model.day" id="report-day" aria-label="报告日期" required :min="model.min" max="9999-12-24"
            :data-range-start="model.kind==='week'?model.start:undefined" :data-range-end="model.kind==='week'?model.end:undefined" :data-today-label="model.kind==='week'?'本周':undefined">
          <button v-if="!model.isCurrent" type="button" class="secondary" id="report-period-current">回到{{ model.kind==='week'?'本周':'今天' }}</button>
        </div>
        <p v-if="model.kind==='week'" class="report-period-range" aria-label="统计周期"><strong><time :datetime="model.start">{{ model.start.replaceAll('-','/') }}</time> 至 <time :datetime="model.end">{{ model.end.replaceAll('-','/') }}</time></strong></p>
      </div>
      <small id="report-hearing-summary" role="status">{{ model.hearingNotice }}</small>
      <p v-if="model.integrationNote" class="weekly-update-note" role="status">{{ model.integrationNote }}</p>
      <p v-if="model.updateNotice" class="weekly-update-note" role="status">{{ model.updateNotice }}</p>
    </div>
    <div class="weekly-toolbar">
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
    <section v-if="model.writing" class="report-writing weekly-editor" :aria-label="label+'正文'">
      <div class="report-body-update"><span id="report-body-notice" role="status">{{ model.bodyNotice }}</span><button type="button" class="secondary" id="report-body-undo" :hidden="!model.canUndo">撤回上次更新</button></div>
      <textarea id="report-text" aria-label="报告正文" :placeholder="'点击「生成'+label+'」，按模板整理'+(model.kind==='day'?'当日':'本周')+'工作。生成后可直接修改。'" rows="14" :value="model.text" :readonly="model.bodyReadOnly"/>
      <footer class="weekly-editor-foot"><span id="weekly-save-status" role="status">{{ model.sqlite?model.saveStatus:model.hasText?'已自动保存':'待生成' }}</span></footer>
    </section>
    <section v-else class="report-review" aria-label="分类校对">
      <header class="report-section-head">
        <div><h2 class="visual-section-title"><span class="visual-mark visual-mark-section" data-visual-tone="report" aria-hidden="true"><ReportingIcon name="layers"/></span>分类汇总</h2>
          <div class="report-review-summary">
            <span><ReportingIcon name="layers"/><strong>{{ model.included }}</strong> 项纳入报告</span>
            <template v-if="model.tasks"><span class="report-overview-done"><ReportingIcon name="checkcircle"/><strong>{{ model.done }}</strong> 已完成</span><span><strong>{{ model.tasks-model.done }}</strong> 未完成</span></template>
            <span v-if="model.excluded"><strong>{{ model.excluded }}</strong> 已排除</span>
          </div>
        </div>
        <div class="report-actions"><button type="button" class="secondary" id="report-add" :disabled="model.sqlite"><ReportingIcon name="plus"/>添加补充</button>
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
      <p v-else class="report-empty">本期暂无可汇总的工作记录。</p>
    </section>
  </div>
</template>
