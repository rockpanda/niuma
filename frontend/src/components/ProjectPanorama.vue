<template>
  <svg class="panorama" viewBox="0 0 680 210" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="project-sky" x2="0" y2="1">
        <stop stop-color="#302e68"/><stop offset=".45" stop-color="#8868ae"/><stop offset=".69" stop-color="#f3a08e"/><stop offset="1" stop-color="#514477"/>
      </linearGradient>
      <radialGradient id="project-glow">
        <stop stop-color="#ffc98f" stop-opacity=".85"/><stop offset="1" stop-color="#ffb27c" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="project-water" x2="0" y2="1">
        <stop stop-color="#daa2be"/><stop offset="1" stop-color="#454181"/>
      </linearGradient>
      <path id="project-pine" d="M0 0l-4 13h2l-5 9h4l-6 11H9L3 22h4l-5-9h2Z"/>
    </defs>
    <path fill="url(#project-sky)" d="M0 0h680v210H0z"/>
    <circle cx="479" cy="91" r="121" fill="url(#project-glow)"/>
    <circle cx="479" cy="91" r="27" fill="#ffe3b2"/>
    <g fill="#fff0d4">
      <circle v-for="i in 34" :key="i" :cx="(i*137)%680" :cy="(i*i*13)%69" :r="i%3===0?1:.55" opacity=".7"/>
      <path opacity=".45" d="M335 77h102l-55-3zm146 22h84l-43-3zM192 55h131l-58-3z"/>
    </g>
    <path fill="#856097" d="M0 92l199-43 62 37 42-12 58 35 50-19 51 23 28-6 30 9 89-49 71 39v71H0z"/>
    <path fill="#574785" d="M0 58l137 38 55-24 32 10 44-26 17 14 11-2 61 47 19-5 72 28 37-19 26 5 48-34 8 2 26-21 14 8 73-46v137H0z"/>
    <path fill="#b19bc8" opacity=".65" d="M232 77l36-21 17 14 11-2 33 26-38-18-9 3-15-14-12 11 2-8zM559 90l8 2 26-21 14 8 21-13-21 22-14-9-8 11 1-6-19 14z"/>
    <path fill="#39386c" d="M0 98l148-40 117 68 58-17 64 27 51 9 41-6 36-7 47-24 20 3 98-46v98H0z"/>
    <path fill="url(#project-water)" d="M0 148h680v62H0z"/>
    <path fill="#ffdfbf" opacity=".7" d="M453 150h52l-28 2zm12 5h39l-27 2zm-21 7h78l-57 2zm21 8h40l-31 2zm-15 8h28l20 2z"/>
    <path fill="#242549" d="M0 82l235 27 56 26 63 6 58 14-103 6 87 15 49 34H0zm680 10-93 42-21 5-22 13 76 9 60-18z"/>
    <g fill="#181b37">
      <use v-for="i in 24" :key="i" href="#project-pine" :transform="`translate(${690-i*6} ${79+i*3.8-(i*i%7)*3}) scale(${.6+(i%7)*.13} ${2.6-i*.035})`"/>
      <path d="M680 112 599 156 547 180 516 193 452 210H680Z"/>
    </g>
  </svg>
</template>
<style scoped>
.panorama{position:absolute;right:0;bottom:0;height:100%;width:min(70%,820px);z-index:-1;mask-image:linear-gradient(90deg,transparent,#000 63%);pointer-events:none}
@media(max-width:760px){.panorama{width:100%;height:145px;opacity:.55;mask-image:linear-gradient(90deg,transparent,#000),linear-gradient(transparent,#000 50%);mask-composite:intersect}}
</style>
