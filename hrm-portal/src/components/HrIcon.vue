<script setup lang="ts"></script>

<template>
  <svg class="hr-ico" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><g class="pc"><circle cx="12" cy="4.6" r="2.1"/><path d="M8.6 11.2a3.4 3.4 0 0 1 6.8 0z"/></g><g class="pl"><circle cx="5.2" cy="7.4" r="1.6"/><path d="M2.3 12.6a2.9 2.9 0 0 1 5.8 0z"/></g><g class="pr"><circle cx="18.8" cy="7.4" r="1.6"/><path d="M15.9 12.6a2.9 2.9 0 0 1 5.8 0z"/></g><g class="hand"><rect x="1" y="15.2" width="3.6" height="7.6" rx="1"/><path d="M5.8 16.2h4.2l2.6-.9c1.6-.5 3.4-.2 3.4 1.2 0 .7-.5 1.2-1.2 1.4l-2.9.6h4.9l3.6-2.6c1.1-.8 2.4.5 1.5 1.5l-4.4 4.9c-.6.7-1.5 1-2.4 1H5.8z"/></g></g></svg>
</template>

<style scoped>
.hr-ico{width:1.2em;height:1.2em;flex:none;color:#D97757;overflow:visible;position:relative;top:-.16em}
.hr-ico .hand{animation:hr-hand 3s ease-in-out infinite}
.hr-ico .pc{animation:hr-rise 3s ease-in-out infinite}
.hr-ico .pl{animation:hr-rise 3s ease-in-out .18s infinite}
.hr-ico .pr{animation:hr-rise 3s ease-in-out .36s infinite}
@keyframes hr-hand{0%,100%{transform:translateY(0)}50%{transform:translateY(2px)}}
@keyframes hr-rise{0%,100%{transform:translateY(1.6px)}50%{transform:translateY(-2px)}}
@media (prefers-reduced-motion:reduce){.hr-ico .hand,.hr-ico .pc,.hr-ico .pl,.hr-ico .pr{animation:none}}
</style>
