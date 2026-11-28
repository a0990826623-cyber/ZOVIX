(function(){
  const KEY_URL="zovix_api_url",KEY_TOKEN="zovix_api_token";
  function baseUrl(){return (localStorage.getItem(KEY_URL)||"").trim().replace(/\/$/,"");}
  function token(){return localStorage.getItem(KEY_TOKEN)||"";}
  async function request(path,options={}){
    const base=baseUrl();
    if(!base)throw new Error("أدخل رابط الخادم أولاً");
    if(!/^https:\/\//i.test(base))throw new Error("يجب استخدام رابط HTTPS آمن");
    const headers={...(options.headers||{})};
    if(options.body!==undefined && !Object.keys(headers).some(k=>k.toLowerCase()==="content-type"))headers["Content-Type"]="application/json";
    if(token())headers.Authorization="Bearer "+token();
    let response;
    try{response=await fetch(base+path,{...options,headers});}
    catch(error){throw new Error("تعذر الاتصال بالخادم. تحقق من الرابط والإنترنت وإعدادات CORS.");}
    const raw=await response.text();
    let data={};
    if(raw){try{data=JSON.parse(raw);}catch{data={error:raw.slice(0,180)||"استجابة غير مفهومة من الخادم"};}}
    if(!response.ok)throw new Error(data.error||("فشل الطلب (HTTP "+response.status+")"));
    return data;
  }
  function idPath(id){if(!id)throw new Error("معرّف المحادثة غير صالح");return encodeURIComponent(id);}
  window.ZovixAPI={
    baseUrl,token,
    setBaseUrl(value){const v=String(value||"").trim().replace(/\/$/,"");if(v&&!/^https:\/\//i.test(v))throw new Error("رابط الخادم يجب أن يبدأ بـ https://");localStorage.setItem(KEY_URL,v);},
    async health(){return request("/api/health");},
    async requestOtp(phone){return request("/api/auth/request-otp",{method:"POST",body:JSON.stringify({phone})});},
    async verifyOtp(phone,code){const result=await request("/api/auth/verify-otp",{method:"POST",body:JSON.stringify({phone,code})});if(result.token)localStorage.setItem(KEY_TOKEN,result.token);return result;},
    async me(){return request("/api/me");},
    async updateProfile(displayName){return request("/api/me",{method:"PATCH",body:JSON.stringify({displayName})});},
    async chats(){return request("/api/chats");},
    async createChat({kind="direct",title="",memberIds=[]}={}){return request("/api/chats",{method:"POST",body:JSON.stringify({kind,title,memberIds})});},
    async members(chatId){return request("/api/chats/"+idPath(chatId)+"/members");},
    async addMember(chatId,userId){return request("/api/chats/"+idPath(chatId)+"/members",{method:"POST",body:JSON.stringify({userId})});},
    async removeMember(chatId,userId){return request("/api/chats/"+idPath(chatId)+"/members/"+encodeURIComponent(userId),{method:"DELETE"});},
    async messages(chatId){return request("/api/chats/"+idPath(chatId)+"/messages");},
    async sendMessage(chatId,body){return request("/api/chats/"+idPath(chatId)+"/messages",{method:"POST",body:JSON.stringify({body})});},
    async markRead(chatId){return request("/api/chats/"+idPath(chatId)+"/read",{method:"POST"});},
    logout(){localStorage.removeItem(KEY_TOKEN);}
  };
})();