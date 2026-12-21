<script setup lang="ts">
import CoreIcon from './CoreIcon.vue'
defineProps<{ version: string; brandLogo?: string; localDesktop?: boolean }>()
</script>

<template>
  <div class="shell">
    <aside class="sidebar" aria-label="工作台导航">
      <div class="brand">
        <img v-if="brandLogo" class="brand-mark brand-mark-local" :src="brandLogo" width="34" height="34" alt="">
        <span v-else class="brand-mark" data-icon="panels"></span>
        <div><strong>牛马罗盘</strong></div>
      </div>
      <button class="search" id="search-open"><span data-icon="search"></span><span>搜索任务</span><kbd>⌘ K</kbd></button>
      <nav class="sidebar-nav" id="sidebar-navigation" aria-label="功能模块，可上下滚动" tabindex="0">
        <details class="module-group" id="task-module" open>
          <summary><span>任务管理</span><span data-icon="right"></span></summary><div id="task-nav"></div>
          <div class="list-module">
            <details class="module-group" id="list-module"><summary><span>我的清单</span><span data-icon="right"></span></summary><div id="list-nav"></div></details>
            <button class="icon-btn add-list" id="add-list" aria-label="新建清单" title="新建清单" data-icon="plus"></button>
          </div>
        </details>
        <details class="module-group" id="project-module"><summary><span>项目与排程</span><span data-icon="right"></span></summary><div id="project-nav"></div></details>
        <details class="module-group" id="knowledge-module"><summary><span>知识与复盘</span><span data-icon="right"></span></summary><div id="knowledge-nav"></div></details>
      </nav>
      <div class="sidebar-foot"><button v-if="localDesktop" id="operations-nav-link" type="button" class="nav-btn" data-view="operations"><CoreIcon name="clock"/><span class="nav-title">提醒与运行</span></button><button id="settings" class="profile" aria-label="个人设置" aria-describedby="sidebar-version">
        <span id="avatar" class="avatar">工</span>
        <span class="profile-text"><strong id="profile-name">我的工作空间</strong><span class="profile-meta"><small>个人设置</small><span class="sidebar-version" id="sidebar-version" title="当前版本">{{ version }}</span></span></span>
        <span data-icon="settings" class="settings-icon"></span>
      </button><div id="sidebar-connection" class="workbench-connection" hidden role="status"><span class="connection-dot"></span><span id="sidebar-connection-text">正在连接</span></div></div>
    </aside>
    <main class="main">
      <header class="topbar"><div class="crumb">
        <button class="icon-btn mobile-nav" id="mobile-nav" aria-label="切换导航" aria-expanded="false" aria-controls="sidebar-navigation" data-icon="menu"></button>
        <span data-icon="panels"></span><span class="crumb-root">工作台</span><span class="slash">/</span><strong id="crumb-current">今日</strong>
      </div><div class="top-actions">
        <button class="icon-btn" id="reminder-open" aria-label="提醒中心" title="提醒中心"></button>
      </div></header>
      <div class="canvas">
        <section class="work" aria-label="任务列表" id="work">
          <div id="hero" hidden></div><div id="metrics" class="metrics"></div>
          <div class="task-toolbar"><div><h2 id="task-heading">任务清单</h2><span id="task-caption"></span></div><div class="task-actions" id="task-actions"></div></div>
          <form class="quick" id="quick"><span data-icon="plus"></span><input id="quick-title" maxlength="120" aria-label="快速新建任务" placeholder="快速新建任务，按 Enter 保存" required><button type="submit" class="primary quick-submit" title="添加任务（Enter）">添加</button></form>
          <div id="tasks"></div><div id="advanced-panel" hidden></div>
        </section>
        <aside class="right" aria-label="日历和交付节点"><section id="calendar" class="panel"></section><section id="milestones" class="panel"></section></aside>
      </div>
    </main>
  </div>
  <dialog id="dialog"><div id="dialog-body"></div></dialog>
  <div id="toast" class="toast" role="status" hidden></div>
  <input hidden type="file" id="import-file" accept="application/json,.json">
</template>
