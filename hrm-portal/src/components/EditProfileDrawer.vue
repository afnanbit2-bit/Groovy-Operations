<script setup lang="ts">
// "Edit profile" drawer from the mock: banner colours (8 presets + 2 custom colour pickers), photo, about me (240, the main app's
// limit), ask me about (up to 5 chips). Saves only those four fields, merged into user_profiles/{uid} (see ScopedStore.saveOwn).
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import Dialog from './Dialog.vue'
import Icon from './Icon.vue'
import PAvatar from './PAvatar.vue'
import { ABOUT_MAX, ASK_LEN, ASK_MAX, BANNER_PRESETS, bannerCss, presetBanner, sanitizeBanner, type Banner } from '@/logic/profile'
import type { ProfileEdit } from '@/stores/me'
import { uploadPhoto, type PhotoUploader } from '@/api/cloudinary'

const props = defineProps<{ initial: ProfileEdit; name: string; uploader?: PhotoUploader }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'save', v: ProfileEdit): void }>()

const d = reactive<{ about: string; photoUrl: string; banner: Banner | null; askMe: string[] }>({
  about: props.initial.about,
  photoUrl: props.initial.photoUrl,
  banner: props.initial.banner ? { ...props.initial.banner } : null,
  askMe: [...props.initial.askMe],
})
const tag = ref('')
const saving = ref(false)
const err = ref('')
const uploading = ref(false)
const file = ref<HTMLInputElement | null>(null)
const ca = ref(d.banner?.a || '#6366f1')
const cb = ref(d.banner?.b || '#ec4899')
const cover = computed(() => bannerCss(d.banner))
const full = computed(() => d.askMe.length >= ASK_MAX)
let blobUrl = ''
onBeforeUnmount(() => blobUrl && URL.revokeObjectURL(blobUrl))

function pickPreset(i: number) {
  d.banner = presetBanner(i)
  ca.value = d.banner.a
  cb.value = d.banner.b
}
function custom() {
  d.banner = sanitizeBanner({ a: ca.value, b: cb.value })
}
const isOn = (i: number) => d.banner?.a === BANNER_PRESETS[i][1] && d.banner?.b === BANNER_PRESETS[i][2]
function addTag() {
  const v = tag.value.trim().slice(0, ASK_LEN)
  if (!v || full.value) return
  if (!d.askMe.some((t) => t.toLowerCase() === v.toLowerCase())) d.askMe.push(v)
  tag.value = ''
}
async function onFile(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (!f) return
  err.value = ''
  uploading.value = true
  try {
    d.photoUrl = await (props.uploader || uploadPhoto)(f)
  } catch (x) {
    err.value = 'Photo upload failed: ' + ((x as Error).message || 'try again')
  } finally {
    uploading.value = false
    ;(e.target as HTMLInputElement).value = ''
  }
}
async function save() {
  saving.value = true
  err.value = ''
  try {
    emit('save', { about: d.about, photoUrl: d.photoUrl, banner: d.banner, askMe: d.askMe })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog title="Edit profile" drawer @close="emit('close')">
    <div class="ed" data-testid="edit-drawer">
      <div class="ed-prev">
        <div class="cover" :style="cover ? { background: cover } : undefined" />
        <span class="ed-av"><PAvatar :name="name" :size="56" :photo="d.photoUrl" /></span>
      </div>
      <div class="ed-sec">
        <h4>Banner colours</h4>
        <div class="ed-sws" role="group" aria-label="Banner gradient">
          <button
            v-for="(g, i) in BANNER_PRESETS"
            :key="g[0]"
            class="sw8"
            :class="{ on: isOn(i) }"
            type="button"
            :aria-label="g[0] + ' banner'"
            :aria-pressed="isOn(i)"
            :style="{ background: `linear-gradient(135deg,${g[1]},${g[2]})` }"
            @click="pickPreset(i)"
          />
        </div>
        <div class="ed-cust">
          <label for="ed-ca">Custom colour 1<input id="ed-ca" v-model="ca" type="color" @input="custom" /></label>
          <label for="ed-cb">Custom colour 2<input id="ed-cb" v-model="cb" type="color" @input="custom" /></label>
          <button class="btn sm" type="button" @click="d.banner = null">Use default</button>
        </div>
      </div>
      <div class="ed-sec">
        <h4>Profile photo</h4>
        <div class="krow">
          <button class="btn out" type="button" :disabled="uploading" data-testid="upload-photo" @click="file?.click()">{{ uploading ? 'Uploading' : 'Upload photo' }}</button>
          <button class="btn" type="button" @click="d.photoUrl = ''">Remove photo</button>
          <input ref="file" type="file" accept="image/*" hidden @change="onFile" />
        </div>
        <span class="tag">Without a photo, your initials are shown.</span>
      </div>
      <div class="ed-sec">
        <h4><label for="ed-about">About me</label></h4>
        <textarea id="ed-about" v-model="d.about" class="inp ta" rows="4" :maxlength="ABOUT_MAX" placeholder="A few lines about you and your work" />
        <div class="ed-cnt"><span>{{ d.about.length }} of {{ ABOUT_MAX }}</span></div>
      </div>
      <div class="ed-sec">
        <h4><label for="ed-tag">Ask me about (optional, up to {{ ASK_MAX }})</label></h4>
        <div class="krow">
          <input
            id="ed-tag"
            v-model="tag"
            class="inp kin"
            type="text"
            :maxlength="ASK_LEN"
            :disabled="full"
            :placeholder="full ? `You can add up to ${ASK_MAX}` : 'For example: Fabric swatches'"
            style="flex: 1; min-width: 0"
            @keydown.enter.prevent="addTag"
          />
          <button class="btn out" type="button" :disabled="full" @click="addTag">Add</button>
        </div>
        <div class="hask">
          <span v-for="(t, i) in d.askMe" :key="t" class="askc">{{ t }}<button type="button" :aria-label="'Remove ' + t" @click="d.askMe.splice(i, 1)"><Icon name="x" :size="12" /></button></span>
        </div>
      </div>
      <p v-if="err" class="se-err" role="alert">{{ err }}</p>
      <div class="ed-foot">
        <button class="btn" type="button" data-close @click="emit('close')">Cancel</button>
        <button class="btn pri" type="button" :disabled="saving || uploading" data-testid="save-profile" @click="save">Save profile</button>
      </div>
    </div>
  </Dialog>
</template>
