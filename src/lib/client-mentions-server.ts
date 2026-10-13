import 'server-only'
import {createAdminClient} from './supabase/admin'
import {clientMentionTargets,encodeClientMentions} from './client-mentions'
/** Called only after the existing send/approval authorization succeeds. */
export async function prepareClientMentions(roomId:string,body:string) {
 if(!body.includes('@')) return body
 const db=createAdminClient()
 const [{data:room,error:roomError},{data:rows,error:rowsError}]=await Promise.all([
  db.from('up_rooms').select('room_name').eq('room_id',roomId).maybeSingle(),
  db.from('up_messages').select('mention_targets,direction,author_name').eq('room_id',roomId).gt('fetched_at',new Date(Date.now()-86400000).toISOString()),
 ])
 if(roomError||rowsError) throw new Error('Could not verify client mention identity. Please retry.')
 return encodeClientMentions(body,clientMentionTargets(rows??[],room?.room_name??null))
}
