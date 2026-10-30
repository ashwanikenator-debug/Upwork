'use client'
export default function ErrorPage({reset}:{reset:()=>void}){return <div className="p-8"><h2 className="text-lg font-semibold">Visibility dashboard could not load</h2><p className="my-3">Your existing results are saved. Please try again.</p><button className="border px-4 py-2" onClick={reset}>Try again</button></div>}
