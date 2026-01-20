export function track(event, payload = {}){
  try{
    // пока просто лог, дальше можно отправлять в backend
    console.log('[track]', event, payload);
  }catch(e){}
}
