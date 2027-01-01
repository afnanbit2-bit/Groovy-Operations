import EntryList, { type EntryListActions, type EntryListVm } from './parts/EntryList'

// Store Accounts, Runner page. VIEW ONLY: see parts/EntryList.tsx.
export default function StoreRunner({ vm, actions }: { vm: EntryListVm; actions: EntryListActions }) {
  return <EntryList vm={vm} actions={actions} />
}
