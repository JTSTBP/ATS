export default function ProfileSource({value, onChange}: {value:string; onChange:(source:string)=>void}) {
  return <label className="block text-sm font-semibold text-slate-700">
    Profile source <b aria-hidden="true">*</b>
    <select required value={value} onChange={event=>onChange(event.target.value)}
      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal">
      <option value="">Select source</option>
      {["LinkedIn","Naukri","Other"].map(source=><option key={source}>{source}</option>)}
    </select>
  </label>
}
