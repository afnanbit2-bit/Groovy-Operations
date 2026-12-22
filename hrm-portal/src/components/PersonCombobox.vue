<script setup lang="ts">
// Reports "Search person" type-ahead (approved mock: report-person-typeahead-mock). Typing lists matching people (names starting with the text first,
// then names with a word starting with it); picking one sets `pid` (the employee id the report filters on, exactly) and `q` (their name, for display).
// Typing without picking leaves `pid` empty, so the text still works as the old name / id substring search. The list is the people the report already
// loaded: nothing is read from Firestore here.
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '@/components/Icon.vue'
import GradeBadge from '@/components/GradeBadge.vue'
import PAvatar from '@/components/PAvatar.vue'
import { suggestPeople, type Person } from '@/logic/reports'

const props = withDefaults(defineProps<{ people: Person[]; q: string; pid: string; uid: string; inline?: boolean; testid?: string }>(), { inline: false, testid: '' })
const emit = defineEmits<{ (e: 'update:q', v: string): void; (e: 'update:pid', v: string): void }>()

const root = ref<HTMLElement | null>(null)
const input = ref<HTMLInputElement | null>(null)
const list = ref<HTMLElement | null>(null)
const open = ref(false)
const act = ref(0)
const picked = computed(() => !!props.pid)
const results = computed(() => (picked.value ? [] : suggestPeople(props.people, props.q)))
const showList = computed(() => open.value && !picked.value && !!props.q.trim())
const lid = computed(() => props.uid + '-list')
const oid = (i: number) => props.uid + '-opt' + i
const parts = (s: { person: Person; start: number; len: number }) => [s.person.name.slice(0, s.start), s.person.name.slice(s.start, s.start + s.len), s.person.name.slice(s.start + s.len)]

function onInput(e: Event) {
  const v = (e.target as HTMLInputElement).value
  if (props.pid) emit('update:pid', '')
  emit('update:q', v)
  act.value = 0
  open.value = true
}
function pick(i: number) {
  const s = results.value[i]
  if (!s) return
  emit('update:q', s.person.name)
  emit('update:pid', s.person.id)
  open.value = false
}
function clear() {
  emit('update:pid', '')
  emit('update:q', '')
  open.value = false
  void nextTick(() => input.value?.focus())
}
async function scrollAct() {
  await nextTick()
  list.value?.querySelector<HTMLElement>('.on')?.scrollIntoView?.({ block: 'nearest' })
}
function onKey(e: KeyboardEvent) {
  const n = results.value.length
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (!showList.value) { open.value = true; return }
    act.value = (act.value + 1) % Math.max(n, 1)
    void scrollAct()
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    if (!showList.value) { open.value = true; return }
    act.value = (act.value - 1 + n) % Math.max(n, 1)
    void scrollAct()
  } else if (e.key === 'Enter') {
    if (showList.value && n) { e.preventDefault(); pick(act.value) }
  } else if (e.key === 'Escape') {
    if (showList.value) { e.preventDefault(); e.stopPropagation(); open.value = false }
    else if (props.q || props.pid) { e.preventDefault(); e.stopPropagation(); clear() }
  }
}
function outside(e: Event) {
  if (root.value && !root.value.contains(e.target as Node)) open.value = false
}
onMounted(() => document.addEventListener('click', outside))
onBeforeUnmount(() => document.removeEventListener('click', outside))
</script>

<template>
  <div ref="root" class="pc" :class="{ has: picked, typed: !!q && !picked, inline }">
    <div class="pc-box">
      <Icon class="pc-si" name="search" :size="14" />
      <input
        ref="input"
        :value="q"
        class="inp"
        type="text"
        role="combobox"
        placeholder="Search person"
        aria-label="Search person or ID"
        aria-autocomplete="list"
        autocomplete="off"
        :aria-expanded="showList"
        :aria-controls="lid"
        :aria-activedescendant="showList && results.length ? oid(act) : undefined"
        :data-rf="testid || undefined"
        data-testid="person-input"
        @input="onInput"
        @focus="open = !!q && !picked"
        @keydown="onKey"
      />
      <button v-if="q || pid" type="button" class="pc-x" aria-label="Clear person" data-testid="person-clear" @click="clear"><Icon name="x" :size="12" /></button>
    </div>
    <div v-show="showList" :id="lid" ref="list" class="pc-pop" role="listbox" aria-label="People" data-testid="person-list" @mousedown.prevent>
      <template v-if="results.length">
        <div v-for="(s, i) in results" :id="oid(i)" :key="s.person.id" class="pc-opt" :class="{ on: i === act }" role="option" :aria-selected="i === act" data-testid="person-opt" :data-pid="s.person.id" @mousemove="act = i" @click="pick(i)">
          <PAvatar :name="s.person.name" :size="28" />
          <span class="pc-nm"><b class="pc-n"><template v-if="s.len">{{ parts(s)[0] }}<mark>{{ parts(s)[1] }}</mark>{{ parts(s)[2] }}</template><template v-else>{{ s.person.name }}</template></b><span>{{ s.person.dept }}<template v-if="s.rank === 2"> · ID {{ s.person.id }}</template></span></span>
          <GradeBadge :grade="s.person.grade" :size="20" />
        </div>
        <div class="pc-hint" aria-hidden="true"><span><kbd>&uarr;</kbd> <kbd>&darr;</kbd> move</span><span><kbd>Enter</kbd> pick</span><span><kbd>Esc</kbd> close</span></div>
      </template>
      <div v-else class="pc-empty" data-testid="person-empty"><span class="pc-ei"><Icon name="search" :size="14" /></span><span>No one matches &ldquo;{{ q.trim() }}&rdquo;<small>Check the spelling or try the first letters of a name.</small></span></div>
    </div>
    <span class="sr-only" role="status" aria-live="polite">{{ showList ? (results.length ? results.length + (results.length === 1 ? ' person' : ' people') : 'No one matches') : '' }}</span>
  </div>
</template>
