<template>
  <section id="invite-section" class="tool-tile" hidden>
    <form id="invite-form" class="collab-form">
      <label class="field"><span>邀请校验码</span><input id="invite-proof" required type="password" maxlength="80" autocomplete="off"></label>
      <button class="primary">验证邀请</button>
    </form>
  </section>
  <section id="guest-feishu" class="tool-tile" hidden>
    <button id="guest-feishu-start" type="button" class="secondary"></button>
    <p id="guest-feishu-status" class="tool-empty" role="status"></p>
  </section>
</template>
