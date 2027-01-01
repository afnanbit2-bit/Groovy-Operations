import EntryList, { type EntryListActions, type EntryListVm } from './parts/EntryList'

// Store Accounts, Category page. VIEW ONLY: see parts/EntryList.tsx.
export default function StoreCategory({ vm, actions }: { vm: EntryListVm; actions: EntryListActions }) {
  return <EntryList vm={vm} actions={actions} />
}
