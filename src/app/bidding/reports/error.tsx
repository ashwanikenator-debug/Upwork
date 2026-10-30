'use client'
import {buttonClass} from '@/components/ui'
export default function Error({reset}:{reset:()=>void}){return <div role="alert" className="space-y-4 p-8"><p>Could not load bidding activity. Please try again.</p><button onClick={()=>reset()} className={buttonClass('primary')}>Try again</button></div>}
