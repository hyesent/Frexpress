import { supabase, getCurrentUserId, api } from './supabase';

type DbResult<T=any> = { data: T; error: any };
const db = () => {
  if (!supabase) throw new Error('Supabase is not configured. Check your project URL and anon key.');
  return supabase;
};
const unwrap = <T=any>(result: DbResult<T>): T => {
  if (result.error) throw new Error(result.error.message || 'The database request failed.');
  return result.data;
};
const me = () => {
  const id = getCurrentUserId();
  if (!id) throw new Error('Your session has expired. Please sign in again.');
  return id;
};
const nowIso = () => new Date().toISOString();

export async function getMyProfile() {
  const { data, error } = await db().from('users').select('*').eq('id', me()).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}
export async function createMyProfile(payload: any) {
  const { data, error } = await db().from('users').insert({ ...payload, id: me() }).select('*').single();
  if (error) throw new Error(error.message);
  return data;
}
export async function updateMyProfile(payload: any) {
  const { data, error } = await db().from('users').update(payload).eq('id', me()).select('*').single();
  if (error) throw new Error(error.message);
  return data;
}
export async function getPublicProfileById(id: string) {
  const { data, error } = await db().from('public_profiles').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}
export async function getPublicProfileByUsername(username: string) {
  const { data, error } = await db().from('public_profiles').select('*').eq('username', username).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}
export async function getPublicProfilesByUsernames(usernames: string[]) {
  const names = [...new Set(usernames.map((name) => String(name).trim().replace(/^@/, '').toLowerCase()).filter((name) => /^[a-z0-9_.]{1,30}$/.test(name)))];
  if (!names.length) return [];
  const { data, error } = await db().from('public_profiles')
    .select('id,username,display_name,avatar_features,avatar_background_id,avatar_url,avatar_mode')
    .or(names.map((name) => `username.ilike.${name}`).join(','));
  if (error) throw new Error(error.message);
  return data || [];
}

export async function getPublicProfiles(ids: string[]) {
  if (!ids.length) return [];
  const uniqueIds=[...new Set(ids)];
  const withAvatar=await db().from('public_profiles')
    .select('id,username,display_name,avatar_features,avatar_background_id,avatar_url,avatar_mode,bio,web_link,location,country,gender,job,age_class,is_private,verified_tier,joined_at,created_at,liked_posts_public,bookmarks_public,comments_public')
    .in('id',uniqueIds);
  if(!withAvatar.error)return withAvatar.data||[];
  // Older deployments may not yet have applied the avatar view migration.
  // Keep relationship requests usable while the avatar column is being rolled out.
  if(!/avatar_features|avatar_background_id|avatar_url|avatar_mode|column.*does not exist|schema cache/i.test(withAvatar.error.message||''))throw new Error(withAvatar.error.message);
  const fallback=await db().from('public_profiles')
    .select('id,username,display_name,bio,web_link,location,country,gender,job,age_class,is_private,verified_tier,joined_at,created_at,liked_posts_public,bookmarks_public,comments_public')
    .in('id',uniqueIds);
  if(fallback.error)throw new Error(fallback.error.message);
  return fallback.data||[];
}

export async function getFeed(scope: 'country'|'world'|'following'|'friends', limit=40, offset=0, section?: string) {
  const client = db();
  const result = await client.rpc('get_feed_v2', { p_scope:scope, p_section:section||'All', p_limit:limit, p_offset:offset });
  const data = result.data as any[] | null;
  const error = result.error;
  if (error) throw new Error(error.message);
  const posts: any[] = (data || []) as any[];
  if (!posts.length) return [];
  const ids: string[] = posts.map((p: any) => String(p.id));
  const authorIds: string[] = [...new Set<string>(posts.map((p: any) => p.author_id).filter((x: any): x is string => Boolean(x)))];
  const channelIds: string[] = [...new Set<string>(posts.map((p: any) => p.channel_id).filter((x: any): x is string => Boolean(x)))];
  const quotedIds: string[] = [...new Set<string>(posts.map((p: any) => p.quoted_post_id).filter((x: any): x is string => Boolean(x)))];
  const [profiles, channelsResult, engagements, comments, quotedResult] = await Promise.all([
    getPublicProfiles(authorIds),
    channelIds.length ? client.from('channels').select('id,business_name,category,verification_status,badge').in('id', channelIds) : Promise.resolve({ data: [], error: null }),
    client.from('post_engagement').select('post_id,kind').in('post_id', ids),
    client.from('comments').select('id,post_id').in('post_id', ids).is('deleted_at', null),
    quotedIds.length ? client.from('posts').select('*').in('id', quotedIds).is('deleted_at', null) : Promise.resolve({data:[],error:null}),
  ]);
  if (channelsResult.error) throw new Error(channelsResult.error.message);
  if (engagements.error) throw new Error(engagements.error.message);
  if (comments.error) throw new Error(comments.error.message);
  if (quotedResult.error) throw new Error(quotedResult.error.message);
  const quotedAuthorIds = [...new Set<string>((quotedResult.data || []).map((p: any) => p.author_id).filter(Boolean))];
  const quotedAuthors = quotedAuthorIds.length ? await getPublicProfiles(quotedAuthorIds) : [];
  const profileMap = new Map<string, any>([...profiles, ...quotedAuthors].map((p: any) => [p.id, p] as [string, any]));
  const channelMap = new Map<string, any>((channelsResult.data || []).map((c: any) => [c.id, c] as [string, any]));
  const quotedMap = new Map<string, any>((quotedResult.data || []).map((p: any) => [p.id, { ...p, author: profileMap.get(p.author_id) || null }] as [string, any]));
  const counts = new Map<string, any>();
  for (const id of ids) counts.set(id, { like_count: 0, repost_count: 0, share_count: 0, bookmark_count: 0, comment_count: 0, quote_count: 0, view_count: 0 });
  for (const row of engagements.data || []) {
    const c = counts.get(row.post_id);
    if (c && row.kind === 'like') c.like_count++;
    if (c && row.kind === 'repost') c.repost_count++;
    if (c && row.kind === 'share') c.share_count++;
    if (c && row.kind === 'bookmark') c.bookmark_count++;
  }
  const quoteCounts = await Promise.all(ids.map(async (id) => {
    const result = await client.from('posts').select('id', { count: 'exact', head: true }).eq('quoted_post_id', id).is('deleted_at', null);
    if (result.error) throw new Error(result.error.message);
    return [id, result.count || 0] as const;
  }));
  const viewCounts = await Promise.all(ids.map(async (id) => [id, await getPublicPostViewCount(id)] as const));
  for (const [id, count] of quoteCounts) counts.get(id).quote_count = count;
  for (const [id, count] of viewCounts) counts.get(id).view_count = count;
  for (const row of comments.data || []) {
    const c = counts.get(row.post_id);
    if (c) c.comment_count++;
  }
  let enriched = posts.map((p: any) => {
    const channel = p.channel_id ? channelMap.get(p.channel_id) : null;
    const author = channel
      ? { id: channel.id, display_name: channel.business_name, username: '', is_channel: true, category: channel.category, verification_status: channel.verification_status, badge: channel.badge }
      : profileMap.get(p.author_id) || null;
    return { ...p, author, quoted_post: p.quoted_post_id ? (quotedMap.get(p.quoted_post_id) || null) : null, ...(counts.get(p.id) || {}) };
  });
  return enriched;
}


export async function getPostQuotes(postId: string) {
  const { data, error } = await db().from('posts').select('*').eq('quoted_post_id', postId)
    .is('deleted_at', null).order('created_at', { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  const rows = data || [];
  const profiles = await getPublicProfiles([...new Set<string>(rows.map((p: any) => String(p.author_id||'')).filter(Boolean))]);
  const map = new Map(profiles.map((p: any) => [p.id, p]));
  return rows.map((p: any) => ({ ...p, author: map.get(p.author_id) || null }));
}

export async function getPost(postId: string) {
  const { data, error } = await db().from('posts').select('*').eq('id', postId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('This post is unavailable or you do not have permission to view it.');
  const [likeCount,repostCount,shareCount,bookmarkCount,commentCount,quoteCount,viewCount] = await Promise.all([
    ...(['like','repost','share','bookmark'] as const).map(async (kind) => {
      const result = await db().from('post_engagement').select('post_id',{count:'exact',head:true}).eq('post_id',postId).eq('kind',kind);
      if (result.error) throw new Error(result.error.message);
      return result.count || 0;
    }),
    db().from('comments').select('id',{count:'exact',head:true}).eq('post_id',postId).is('deleted_at',null).then((r:any)=>{if(r.error)throw new Error(r.error.message);return r.count||0}),
    db().from('posts').select('id',{count:'exact',head:true}).eq('quoted_post_id',postId).is('deleted_at',null).then((r:any)=>{if(r.error)throw new Error(r.error.message);return r.count||0}),
    getPublicPostViewCount(postId),
  ]);
  const counts = {like_count:likeCount,repost_count:repostCount,share_count:shareCount,bookmark_count:bookmarkCount,comment_count:commentCount,quote_count:quoteCount,view_count:viewCount};
  if (data.channel_id) {
    const { data: channel, error: channelError } = await db().from('channels')
      .select('id,business_name,category,verification_status,badge').eq('id', data.channel_id).maybeSingle();
    if (channelError) throw new Error(channelError.message);
    return { ...data, ...counts, author: channel ? { id: channel.id, display_name: channel.business_name, username: '', is_channel: true, category: channel.category, verification_status: channel.verification_status, badge: channel.badge } : null };
  }
  let author:any = await getPublicProfileById(data.author_id).catch(() => null);
  if(data.business_profile_id){const {data:businessProfile,error:businessError}=await db().from('business_profiles').select('business_name,category,location').eq('id',data.business_profile_id).maybeSingle();if(businessError)throw new Error(businessError.message);if(businessProfile)author={...(author||{}),display_name:businessProfile.business_name||author?.display_name,username:author?.username||'',is_business:true,business_category:businessProfile.category,business_location:businessProfile.location};}
  let quoted_post = null;
  if (data.quoted_post_id) {
    const { data: original, error: originalError } = await db().from('posts').select('*').eq('id', data.quoted_post_id).maybeSingle();
    if (originalError) throw new Error(originalError.message);
    if (original) quoted_post = { ...original, author: await getPublicProfileById(original.author_id).catch(() => null) };
  }
  return { ...data, ...counts, author, quoted_post };
}
export async function getPostComments(postId: string) {
  const { data, error } = await db().from('comments').select('*').eq('post_id', postId)
    .is('deleted_at', null).order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  const rows = data || [];
  const profiles = await getPublicProfiles([...new Set<string>(rows.map((c: any) => String(c.author_id||'')).filter(Boolean))]);
  const map = new Map(profiles.map((p: any) => [p.id, p]));
  return rows.map((c: any) => ({ ...c, author: map.get(c.author_id) || null }));
}
export async function createPostComment(postId: string, body: string, parentCommentId: string | null = null) {
  return api(`/posts/${postId}/comments`, { method: 'POST', body: JSON.stringify({ body: body.trim(), parent_comment_id: parentCommentId }) });
}
export async function updatePostComment(commentId: string, body: string) {
  return api(`/comments/${commentId}`, { method: 'PATCH', body: JSON.stringify({ body: body.trim() }) });
}
export async function deletePostComment(commentId: string) {
  const { data, error } = await db().rpc('delete_post_comment', { p_comment_id: commentId });
  if (error) throw new Error(error.message);
  return data;
}
export async function createPost(payload: any, signal?: AbortSignal) {
  const query = db().from('posts').insert({
    ...payload, author_id: me(), author_kind: 'user', channel_id: null,
  }).select('*').single();
  // This PostgREST client version does not expose abortSignal() on query builders.
  // Keep the request compatible with the installed client instead of failing TypeScript compilation.
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}
export async function setPostCommentSettings(postId: string, enabled: boolean, allowlistEnabled: boolean, allowlist: string[]) {
  const client = db();
  const { error: settingsError } = await client.from('post_comment_settings').upsert({
    post_id: postId, comments_enabled: enabled, allowlist_enabled: allowlistEnabled,
  }, { onConflict: 'post_id' });
  if (settingsError) throw new Error(settingsError.message);
  const { error: clearError } = await client.from('comment_allowlist').delete().eq('post_id', postId);
  if (clearError) throw new Error(clearError.message);
  const entries = [...new Set(allowlist.map((x) => x.trim().replace(/^@/, '')).filter(Boolean))];
  if (allowlistEnabled && entries.length) {
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const ids = entries.filter((x) => uuidPattern.test(x));
    const usernames = entries.filter((x) => !uuidPattern.test(x));
    let resolved = [...ids];
    if (usernames.length) {
      const { data, error } = await client.from('public_profiles').select('id,username').in('username', usernames);
      if (error) throw new Error(error.message);
      const found = data || [];
      const foundNames = new Set(found.map((x: any) => String(x.username).toLowerCase()));
      const missing = usernames.filter((x) => !foundNames.has(x.toLowerCase()));
      if (missing.length) throw new Error(`Could not find these allowed accounts: ${missing.join(', ')}`);
      resolved.push(...found.map((x: any) => x.id));
    }
    const uniqueIds = [...new Set(resolved)];
    if (uniqueIds.length) {
      const { error } = await client.from('comment_allowlist').insert(uniqueIds.map((user_id) => ({ post_id: postId, user_id })));
      if (error) throw new Error(error.message);
    }
  }
}
export async function getPostCommentSettings(postId:string){
  const client=db();
  const [{data:settings,error:settingsError},{data:allowed,error:allowedError}]=await Promise.all([
    client.from('post_comment_settings').select('comments_enabled,allowlist_enabled').eq('post_id',postId).maybeSingle(),
    client.from('comment_allowlist').select('user_id').eq('post_id',postId),
  ]);
  if(settingsError)throw new Error(settingsError.message);if(allowedError)throw new Error(allowedError.message);
  const profiles=await getPublicProfiles((allowed||[]).map((x:any)=>x.user_id));
  return {comments_enabled:settings?.comments_enabled??true,allowlist_enabled:settings?.allowlist_enabled??false,allowed_users:profiles};
}
export async function updatePost(postId: string, body: string) {
  const { data, error } = await db().rpc('update_post_with_history', { p_post_id: postId, p_body: body.trim() });
  if (error) throw new Error(error.message);
  return data;
}
export async function getPostEditHistory(postId: string) {
  const { data, error } = await db().from('post_versions').select('id,body,created_at,purge_at').eq('post_id', postId).order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}
export async function softDeletePost(postId: string) {
  const { error } = await db().from('posts').update({ deleted_at: nowIso() }).eq('id', postId);
  if (error) throw new Error(error.message);
}
export async function restorePost(postId: string) {
  const { error } = await db().from('posts').update({ deleted_at: null, deleted_restorable_until: null }).eq('id', postId);
  if (error) throw new Error(error.message);
}
export async function recordPostView(postId: string): Promise<boolean> {
  const { data, error } = await db().rpc('record_post_view', { p_post_id: postId });
  if (error) throw new Error(error.message);
  return Boolean(data?.recorded);
}
export async function getPostViewers(postId: string) {
  const { data, error } = await db().from('post_view_events').select('viewer_id,viewed_at')
    .eq('post_id', postId).order('viewed_at', { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  const rows = data || [];
  const profiles = await getPublicProfiles([...new Set<string>(rows.map((r: any) => String(r.viewer_id||'')).filter(Boolean))]);
  const map = new Map(profiles.map((p: any) => [p.id, p]));
  return rows.map((r: any) => ({ ...r, viewer: map.get(r.viewer_id) || null }));
}

export async function getPublicPostViewCount(postId: string) {
  const { data, error } = await db().rpc('get_public_post_view_count', { p_post_id: postId });
  if (error) throw new Error(error.message);
  return Number(data || 0);
}

export async function searchMyFriends(query: string) {
  const userId = me();
  const { data, error } = await db().from('friends').select('user_a,user_b')
    .or(`user_a.eq.${userId},user_b.eq.${userId}`).limit(500);
  if (error) throw new Error(error.message);
  const ids = [...new Set((data || []).map((r: any) => r.user_a === userId ? r.user_b : r.user_a))];
  if (!ids.length) return [];
  let request = db().from('public_profiles').select('id,username,display_name,bio').in('id', ids);
  const term = query.trim().replace(/^@/, '');
  if (term) request = request.or(`username.ilike.%${term}%,display_name.ilike.%${term}%`);
  const result = await request.order('username').limit(30);
  if (result.error) throw new Error(result.error.message);
  return result.data || [];
}

export async function getPostAnalytics(postId: string) {
  const { data, error } = await db().rpc('get_post_analytics', { p_post_id: postId });
  if (error) throw new Error(error.message);
  return data;
}
export async function setPostEngagement(postId: string, kind: 'like'|'repost'|'bookmark'|'share'|'share', active=true) {
  const client = db();
  if (active) {
    const { error } = await client.from('post_engagement').upsert(
      { post_id: postId, user_id: me(), kind },
      { onConflict: 'post_id,user_id,kind', ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
  } else {
    const { error } = await client.from('post_engagement').delete()
      .eq('post_id', postId).eq('user_id', me()).eq('kind', kind);
    if (error) throw new Error(error.message);
  }
}
export async function hasPostEngagement(postId: string, kind: 'like'|'repost'|'bookmark'|'share') {
  const { data, error } = await db().from('post_engagement').select('post_id')
    .eq('post_id', postId).eq('user_id', me()).eq('kind', kind).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}
export async function setPostFeedback(postId: string, kind: 'interested'|'not_interested') {
  const { error } = await db().from('post_feedback').upsert(
    { post_id: postId, user_id: me(), kind }, { onConflict: 'post_id,user_id' },
  );
  if (error) throw new Error(error.message);
}
export async function quotePost(postId: string, addedText: string) {
  const text = addedText.trim();
  if (!text) throw new Error('Add your thoughts before publishing the quote.');
  const { data: original, error: originalError } = await db().from('posts').select('visibility,excluded_ids').eq('id', postId).is('deleted_at', null).single();
  if (originalError || !original) throw new Error(originalError?.message || 'The quoted post is unavailable.');
  const { data, error } = await db().from('posts').insert({
    author_id: me(), author_kind: 'user', body: text, visibility: original.visibility, excluded_ids: original.excluded_ids || [],
    quoted_post_id: postId, channel_id: null,
  }).select('*').single();
  if (error) throw new Error(error.message);
  return data;
}
export async function deleteMyComments() {
  const { error } = await db().from('comments').update({ deleted_at: nowIso() }).eq('author_id',me()).is('deleted_at',null);
  if (error) throw new Error(error.message);
}
export async function likeComment(commentId: string, active = true) {
  const { error } = await db().rpc('set_comment_like', { p_comment_id: commentId, p_active: active });
  if (error) throw new Error(error.message);
}


export async function followUser(targetId: string) {
  const { data, error } = await db().rpc('create_follow_request', { p_target_id: targetId });
  if (error) throw new Error(error.message);
  return data;
}
export async function createFriendship(otherId: string) {
  const { data, error } = await db().rpc('create_friend_request', { p_other_id: otherId });
  if (error) throw new Error(error.message);
  return data;
}
export async function getIncomingFriendRequests() {
  const { data, error } = await db().from('friend_requests').select('id,sender_id,created_at').eq('recipient_id', me()).eq('status','pending').order('created_at',{ascending:false});
  if (error) throw new Error(error.message);
  const profiles = await getPublicProfiles((data||[]).map((x:any)=>x.sender_id));
  const byId = new Map(profiles.map((p:any)=>[p.id,p]));
  return (data||[]).map((x:any)=>({...x,profile:byId.get(x.sender_id)||null}));
}
export async function resolveFriendRequest(requestId:string, accept:boolean) {
  const { data, error } = await db().rpc('resolve_friend_request', { p_request_id:requestId, p_accept:accept });
  if (error) throw new Error(error.message);
  return data;
}
export async function getIncomingFollowRequests() {
  const { data, error } = await db().from('follows').select('follower_id,created_at')
    .eq('target_id', me()).eq('state', 'pending').order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  const profiles = await getPublicProfiles((data || []).map((x: any) => x.follower_id));
  const byId = new Map<string, any>(profiles.map((p: any) => [p.id, p] as [string, any]));
  return (data || []).map((x: any) => ({ ...x, profile: byId.get(x.follower_id) || null }));
}
export async function acceptFollowRequest(followerId: string) {
  const { data, error } = await db().rpc('accept_follow_request', { p_follower_id: followerId });
  if (error) throw new Error(error.message);
  return data;
}
export async function declineFollowRequest(followerId: string) {
  const { error } = await db().from('follows').delete()
    .eq('follower_id', followerId).eq('target_id', me()).eq('state', 'pending');
  if (error) throw new Error(error.message);
}
export async function unfollowUser(targetId: string) {
  const { error } = await db().from('follows').delete().eq('follower_id', me()).eq('target_id', targetId);
  if (error) throw new Error(error.message);
}
export async function removeFriend(otherId: string) {
  const { error } = await db().rpc('remove_friendship', { p_other_id: otherId });
  if (error) throw new Error(error.message);
}
export async function getProfileFollowLists(profileId: string) {
  const client = db();
  const [followersResult, followingResult] = await Promise.all([
    client.from('follows').select('follower_id,created_at', { count: 'exact' }).eq('target_id', profileId).eq('state', 'accepted').order('created_at', { ascending: false }).limit(500),
    client.from('follows').select('target_id,created_at', { count: 'exact' }).eq('follower_id', profileId).eq('state', 'accepted').order('created_at', { ascending: false }).limit(500),
  ]);
  if (followersResult.error) throw new Error(followersResult.error.message);
  if (followingResult.error) throw new Error(followingResult.error.message);
  const followerIds=(followersResult.data||[]).map((row:any)=>String(row.follower_id));
  const followingIds=(followingResult.data||[]).map((row:any)=>String(row.target_id));
  const profiles=await getPublicProfiles([...new Set([...followerIds,...followingIds])]);
  const byId=new Map(profiles.map((profile:any)=>[String(profile.id),profile]));
  return {followers:followerIds.map((id:string)=>byId.get(id)).filter(Boolean),following:followingIds.map((id:string)=>byId.get(id)).filter(Boolean),followerCount:followersResult.count??followerIds.length,followingCount:followingResult.count??followingIds.length};
}

export async function getRelationshipState(otherId: string) {
  const client = db(), userId = me();
  const [userA, userB] = [userId, otherId].sort();
  const [follow, reverse, friend, friendRequest] = await Promise.all([
    client.from('follows').select('state').eq('follower_id', userId).eq('target_id', otherId).maybeSingle(),
    client.from('follows').select('state').eq('follower_id', otherId).eq('target_id', userId).maybeSingle(),
    client.from('friends').select('user_a,user_b').eq('user_a', userA).eq('user_b', userB).maybeSingle(),
    client.from('friend_requests').select('id,sender_id,recipient_id,status').eq('status','pending')
      .or(`and(sender_id.eq.${userId},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${userId})`).maybeSingle(),
  ]);
  for (const r of [follow, reverse, friend, friendRequest]) if (r.error) throw new Error(r.error.message);
  const isFriend = Boolean(friend.data);
  return { followState: follow.data?.state || null, reverseFollowState: reverse.data?.state || null, isFriend, friendRequest: friendRequest.data || null };
}
export async function getRecentPostViews(userId=me()) {
  const { data, error } = await db().from('post_view_history')
    .select('post_id,first_viewed_at,last_viewed_at,posts(*)')
    .eq('user_id', userId).order('last_viewed_at', { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  return data || [];
}
export async function getProfileVisitors(userId=me()) {
  const { data, error } = await db().from('profile_visits')
    .select('visitor_id,first_visited_at,last_visited_at,visit_count')
    .eq('profile_owner_id', userId).order('last_visited_at', { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  const profiles = await getPublicProfiles((data || []).map((x: any) => x.visitor_id));
  const byId = new Map(profiles.map((p: any) => [p.id, p]));
  return (data || []).map((x: any) => ({ ...x, visitor: byId.get(x.visitor_id) || null }));
}
export async function getProfileActivityCounts(profile: any, own: boolean) {
  const client = db();
  const count = async (query: any) => {
    const { count: total, error } = await query;
    if (error) throw new Error(error.message);
    return Number(total || 0);
  };
  const [posts, reposts, quotes, liked, comments, bookmarks] = await Promise.all([
    count(client.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', profile.id).is('deleted_at', null)),
    count(client.from('post_engagement').select('post_id', { count: 'exact', head: true }).eq('user_id', profile.id).eq('kind', 'repost')),
    count(client.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', profile.id).not('quoted_post_id', 'is', null).is('deleted_at', null)),
    own || profile.liked_posts_public !== false ? count(client.from('post_engagement').select('post_id', { count: 'exact', head: true }).eq('user_id', profile.id).eq('kind', 'like')) : Promise.resolve(0),
    own || profile.comments_public !== false ? count(client.from('comments').select('id', { count: 'exact', head: true }).eq('author_id', profile.id).is('deleted_at', null)) : Promise.resolve(0),
    own || profile.bookmarks_public !== false ? count(client.from('post_engagement').select('post_id', { count: 'exact', head: true }).eq('user_id', profile.id).eq('kind', 'bookmark')) : Promise.resolve(0),
  ]);
  return { Posts: posts, Reposts: reposts, Quotes: quotes, 'Liked posts': liked, Comments: comments, Bookmarks: bookmarks };
}

export async function getProfileActivity(profile: any, active: string, own: boolean) {
  const client = db();
  if (active === 'Recently viewed posts') return own ? getRecentPostViews(profile.id) : [];
  if (active === 'Profile visitors') return own ? getProfileVisitors(profile.id) : [];
  if (active === 'Posts') {
    const { data, error } = await client.from('posts').select('*').eq('author_id', profile.id)
      .is('deleted_at', null).order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error(error.message); return data || [];
  }
  if (active === 'Recently deleted') {
    const { data, error } = await client.from('posts').select('*').eq('author_id', profile.id)
      .not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(50);
    if (error) throw new Error(error.message); return data || [];
  }
  if (active === 'Liked posts' && !own && profile.liked_posts_public === false) return [];
  if (active === 'Bookmarks' && !own && profile.bookmarks_public === false) return [];
  if (active === 'Comments' && !own && profile.comments_public === false) return [];
  if (['Reposts', 'Liked posts', 'Bookmarks'].includes(active)) {
    const kind = active === 'Reposts' ? 'repost' : active === 'Liked posts' ? 'like' : 'bookmark';
    const { data, error } = await client.from('post_engagement').select('post_id,created_at,posts(*)')
      .eq('user_id', profile.id).eq('kind', kind).order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error(error.message); return data || [];
  }
  if (active === 'Quotes') {
    const { data, error } = await client.from('posts').select('*')
      .eq('author_id', profile.id).not('quoted_post_id', 'is', null).is('deleted_at', null)
      .order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error(error.message);
    const rows = data || [];
    const originals = rows.map((r: any) => r.quoted_post_id).filter(Boolean);
    const { data: quoted, error: quotedError } = originals.length ? await client.from('posts').select('*').in('id', originals) : {data:[],error:null};
    if (quotedError) throw new Error(quotedError.message);
    const profiles = await getPublicProfiles([...(rows.map((r:any)=>r.author_id)), ...((quoted||[]).map((r:any)=>r.author_id))]);
    const profileMap = new Map(profiles.map((p:any)=>[p.id,p]));
    const quotedMap = new Map((quoted||[]).map((p:any)=>[p.id,{...p,author:profileMap.get(p.author_id)}]));
    return rows.map((r:any)=>({...r,author:profileMap.get(r.author_id),quoted_post:quotedMap.get(r.quoted_post_id)||null}));
  }
  const { data, error } = await client.from('comments').select('*,posts(*)')
    .eq('author_id', profile.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  const authored=data||[];
  const postIds=[...new Set(authored.map((row:any)=>row.post_id).filter(Boolean))];
  if(!postIds.length)return [];
  const {data:threadRows,error:threadError}=await client.from('comments').select('*').in('post_id',postIds).is('deleted_at',null).order('created_at',{ascending:true});
  if(threadError)throw new Error(threadError.message);
  const all=threadRows||[];
  const profiles=await getPublicProfiles([...new Set(all.map((row:any)=>row.author_id).filter(Boolean))]);
  const profileMap=new Map(profiles.map((person:any)=>[person.id,person]));
  const byPost=new Map<string,any[]>();
  for(const row of all){const list=byPost.get(row.post_id)||[];list.push({...row,author:profileMap.get(row.author_id)||null,children:[]});byPost.set(row.post_id,list)}
  const result=authored.map((target:any)=>{
    const list=byPost.get(target.post_id)||[];const map=new Map(list.map((node:any)=>[node.id,node]));
    const roots:any[]=[];for(const node of list){const parent=node.parent_comment_id?map.get(node.parent_comment_id):null;if(parent)parent.children.push(node);else roots.push(node)}
    const targetNode=map.get(target.id);if(!targetNode)return {...target,comment_path:null};
    const keep=(node:any):any|null=>{if(node.id===target.id)return {...node,is_target:true};const childPaths=(node.children||[]).map(keep).filter(Boolean);return childPaths.length?{...node,children:childPaths}:null};
    const pathRoots=roots.map(keep).filter(Boolean);
    const post=Array.isArray(target.posts)?target.posts[0]:(target.posts||null);
    return {...target,author:profileMap.get(target.author_id)||null,posts:post,comment_path:pathRoots[0]||{...targetNode,is_target:true,children:[]}};
  });
  return result;
}
export async function recordProfileVisit(profileId: string) {
  const { error } = await db().rpc('record_profile_visit', { p_profile_id: profileId });
  if (error) throw new Error(error.message);
}

export async function createStory(payload: any) {
  const expires = new Date(Date.now() + payload.ttl_seconds * 1000).toISOString();
  const { data, error } = await db().from('stories').insert({
    author_id: me(), kind: 'text', body: payload.body.trim(), background_id: Math.min(12, Math.max(1, Number(payload.background_id) || 1)), font_style: ['clean','editorial','rounded','mono','bold','handwritten'].includes(payload.font_style) ? payload.font_style : 'clean', text_color: /^#[0-9a-f]{6}$/i.test(payload.text_color || '') ? payload.text_color : '#ffffff', text_size: Math.max(14,Math.min(64,Number(payload.text_size)||28)), text_x: Math.max(12,Math.min(88,Number(payload.text_x)||50)), text_y: Math.max(12,Math.min(88,Number(payload.text_y)||50)), audience_type: payload.audience_type,
    audience: payload.audience, comments_enabled: payload.comments_enabled, likes_enabled: payload.likes_enabled,
    chosen_ttl: `${payload.ttl_seconds} seconds`, expires_at: expires, location: typeof payload.location === 'string' ? payload.location.trim().slice(0,120) || null : null,
  }).select('*').single();
  if (error) throw new Error(error.message);
  return data;
}
export async function getStories() {
  const { data, error } = await db().from('stories').select('*')
    .gt('expires_at', nowIso()).order('created_at', { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  return data || [];
}
export async function hasActivePublicStory(userId: string): Promise<boolean> {
  if (!userId) return false;
  const { data, error } = await db().from('stories').select('id')
    .eq('author_id', userId).eq('audience_type', 'public')
    .gt('expires_at', nowIso()).limit(1);
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}
export async function recordStoryView(storyId: string) {
  const { error } = await db().from('story_views').insert({ story_id: storyId, viewer_id: me() });
  if (error && !String(error.message).toLowerCase().includes('duplicate')) throw new Error(error.message);
}
export async function setStoryLike(storyId: string, active: boolean) {
  const q = active
    ? db().from('story_likes').insert({ story_id: storyId, user_id: me() })
    : db().from('story_likes').delete().eq('story_id', storyId).eq('user_id', me());
  const { error } = await q;
  if (error && !(active && String(error.message).toLowerCase().includes('duplicate'))) throw new Error(error.message);
}
export async function getStoryComments(storyId: string) {
  const { data, error } = await db().from('story_comments').select('*').eq('story_id', storyId).order('created_at');
  if (error) throw new Error(error.message);
  return data || [];
}
export async function createStoryComment(storyId: string, body: string) {
  const { data, error } = await db().from('story_comments')
    .insert({ story_id: storyId, author_id: me(), body: body.trim() }).select('*').single();
  if (error) throw new Error(error.message);
  return data;
}
export async function hasStoryLike(storyId: string) {
  const { data, error } = await db().from('story_likes').select('story_id')
    .eq('story_id', storyId).eq('user_id', me()).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}
export async function getStoryAnalytics(storyId: string) {
  const client = db();
  const [analytics, likes, comments, views] = await Promise.all([
    client.from('story_analytics').select('*').eq('story_id', storyId).maybeSingle(),
    client.from('story_likes').select('story_id', { count: 'exact', head: true }).eq('story_id', storyId),
    client.from('story_comments').select('id', { count: 'exact', head: true }).eq('story_id', storyId),
    client.from('story_views').select('id,viewer_id,viewed_at').eq('story_id', storyId).order('viewed_at',{ascending:false}).limit(5000),
  ]);
  for (const r of [analytics, likes, comments, views]) if (r.error) throw new Error(r.error.message);
  const viewRows=views.data||[];
  const byViewer=new Map<string,{viewer_id:string;view_count:number;last_viewed_at:string}>();
  for(const row of viewRows){const id=String(row.viewer_id);const current=byViewer.get(id);if(current)current.view_count++;else byViewer.set(id,{viewer_id:id,view_count:1,last_viewed_at:row.viewed_at});}
  const viewerProfiles=await getPublicProfiles([...byViewer.keys()]);
  const profileMap=new Map(viewerProfiles.map((p:any)=>[p.id,p]));
  const viewer_breakdown=[...byViewer.values()].map(v=>({...v,viewer:profileMap.get(v.viewer_id)||null}));
  return { ...(analytics.data || {}), likes: likes.count || 0, comments: comments.count || 0, views: viewRows.length, unique_viewers: viewer_breakdown.length, viewer_breakdown };
}

export async function getCommunities() {
  const { data, error } = await db().from('communities').select('*').order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}
export async function getCommunityDirectory() {
  const { data, error } = await db().rpc('list_community_directory');
  if (error) throw new Error(error.message);
  return data || [];
}
export async function getMyCommunityInvitations() {
  const {data,error}=await db().from('community_invitations').select('id,community_id,inviter_id,created_at,communities(name,bio)').eq('invitee_id',me()).eq('status','pending').order('created_at',{ascending:false});
  if(error)throw new Error(error.message);return data||[];
}
export async function respondCommunityInvitation(invitationId:string,accept:boolean) {
  const {data,error}=await db().rpc('respond_community_invitation',{p_invitation_id:invitationId,p_accept:accept});
  if(error)throw new Error(error.message);return data;
}
export async function joinCommunity(communityId:string) {
  const { data, error } = await db().rpc('join_community', { p_community_id:communityId });
  if (error) throw new Error(error.message);
  return data;
}
export async function inviteToCommunity(communityId:string,userOrUsername:string,relation:'follower'|'friend') {
  let userId=userOrUsername.trim().replace(/^@/,'');
  const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!uuidPattern.test(userId)){
    const {data,error}=await db().from('public_profiles').select('id').eq('username',userId).maybeSingle();
    if(error)throw new Error(error.message);
    if(!data?.id)throw new Error(`Could not find @${userId}`);
    userId=data.id;
  }
  const { data, error } = await db().rpc('invite_to_community', { p_community_id:communityId, p_user_id:userId, p_relation:relation });
  if (error) throw new Error(error.message);
  return data;
}
export async function setCommunityGroupNickname(groupId:string,nickname:string,tagColor:string|null) {
  const { data, error } = await db().rpc('set_community_group_nickname',{p_group_id:groupId,p_nickname:nickname.trim()||null,p_tag_color:tagColor});
  if (error) throw new Error(error.message);
  return data;
}
export async function appointCommunityGroupAdmin(communityId:string,groupId:string|null,userId:string,positionTag:string) {
  let resolvedUserId=userId.trim();
  if(!/^[0-9a-f-]{36}$/i.test(resolvedUserId)){
    const {data,error}=await db().from('public_profiles').select('id').eq('username',resolvedUserId.replace(/^@/, '')).maybeSingle();
    if(error)throw new Error(error.message); if(!data?.id)throw new Error('Administrator username was not found'); resolvedUserId=data.id;
  }
  const { data, error } = await db().rpc('appoint_community_group_admin', { p_community_id:communityId, p_group_id:groupId, p_user_id:resolvedUserId, p_position_tag:positionTag, p_level:1 });
  if (error) throw new Error(error.message);
  return data;
}
export async function getCommunityAdminScopes(communityId:string) {
  const {data,error}=await db().from('community_admins').select('id,group_id,admin_type,position_tag').eq('community_id',communityId).eq('user_id',me());
  if(error)throw new Error(error.message);return data||[];
}
export async function isCommunityLevelAdmin(communityId:string) {
  const { data, error } = await db().from('communities').select('id').eq('id',communityId).eq('created_by',me()).maybeSingle();
  if (error) throw new Error(error.message);
  if(data) return true;
  const {data:member,error:memberError}=await db().from('community_members').select('role').eq('community_id',communityId).eq('user_id',me()).maybeSingle();
  if(memberError)throw new Error(memberError.message);if(member?.role==='admin')return true;
  const {data:admins,error:adminError}=await db().from('community_admins').select('id,admin_type').eq('community_id',communityId).is('group_id',null).eq('user_id',me()).maybeSingle();
  if(adminError)throw new Error(adminError.message); return admins?.admin_type==='full';
}
export async function getCommunityMembership(communityId:string) {
  const { data, error } = await db().from('community_members').select('role,joined_at').eq('community_id',communityId).eq('user_id',me()).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}
export async function createCommunity(name: string,bio:string,visibility='public') {
  const { data, error } = await db().rpc('create_community', { p_name:name.trim(),p_bio:bio.trim(),p_visibility:visibility });
  if (error) throw new Error(error.message);
  return data;
}
export async function getCommunityGroups(communityId: string) {
  const { data, error } = await db().from('community_groups').select('*').eq('community_id', communityId).order('created_at', { ascending: true });
  if (error) throw new Error(error.message); return data || [];
}
export async function canManageCommunityGroup(groupId:string) {
  const {data,error}=await db().rpc('can_manage_community_group',{p_group_id:groupId,p_user_id:me()});
  if(error)throw new Error(error.message);return Boolean(data);
}
export async function getCommunityGroupMemberships(groupIds:string[]) {
  if(!groupIds.length)return [];
  const {data,error}=await db().from('community_group_members').select('group_id,nickname,tag_color,joined_at').eq('user_id',me()).in('group_id',groupIds);
  if(error)throw new Error(error.message);return data||[];
}
export async function getCommunityGroupMembers(groupId:string) {
  const {data,error}=await db().from('community_group_members').select('group_id,user_id,nickname,tag_color,joined_at').eq('group_id',groupId).order('joined_at',{ascending:true}).limit(1000);
  if(error)throw new Error(error.message);
  const rows=data||[];const profiles=await getPublicProfiles([...new Set<string>(rows.map((x:any)=>x.user_id))]);const byId=new Map(profiles.map((x:any)=>[x.id,x]));
  return rows.map((x:any)=>({...x,profile:byId.get(x.user_id)||null}));
}
export async function getCommunityAnnouncements(communityId:string,groupId:string|null=null) {
  let query=db().from('community_announcements').select('*').eq('community_id',communityId);
  query=groupId?query.eq('group_id',groupId):query.is('group_id',null);
  const { data, error } = await query.order('is_pinned',{ascending:false}).order('created_at',{ascending:false}).limit(100);
  if (error) throw new Error(error.message); return data || [];
}
export async function createCommunityAnnouncement(communityId:string,body:string,groupId:string|null=null) {
  const { data, error } = await db().rpc('create_community_announcement',{p_community_id:communityId,p_group_id:groupId,p_body:body.trim()});
  if (error) throw new Error(error.message); return data;
}
export async function pinCommunityAnnouncement(id:string,pinned:boolean) {
  const {data,error}=await db().rpc('pin_community_announcement',{p_announcement_id:id,p_pinned:pinned});
  if(error)throw new Error(error.message);return data;
}
export async function getCommunityAdminDirectory(communityId:string) {
  const {data,error}=await db().from('community_admins').select('id,community_id,group_id,user_id,admin_type,level,position_tag,appointed_by,created_at').eq('community_id',communityId).order('created_at',{ascending:true});
  if(error)throw new Error(error.message);
  const rows=data||[];
  const [profiles,groups]=await Promise.all([getPublicProfiles([...new Set(rows.map((x:any)=>x.user_id))]),db().from('community_groups').select('id,name').eq('community_id',communityId)]);
  if(groups.error)throw new Error(groups.error.message);
  const people=new Map(profiles.map((x:any)=>[x.id,x]));const groupMap=new Map((groups.data||[]).map((x:any)=>[x.id,x]));
  return rows.map((x:any)=>({...x,profile:people.get(x.user_id)||null,group:x.group_id?groupMap.get(x.group_id)||null:null}));
}
export async function removeCommunityGroupAdmin(adminId:string){const {data,error}=await db().rpc('remove_community_group_admin',{p_admin_id:adminId});if(error)throw new Error(error.message);return data;}
export async function getCommunitySettings(communityId:string){const {data,error}=await db().from('communities').select('id,member_cap').eq('id',communityId).single();if(error)throw new Error(error.message);return data;}
export async function setCommunityMemberCap(communityId:string,cap:number){const {data,error}=await db().rpc('set_community_member_cap',{p_community_id:communityId,p_member_cap:Math.max(0,Math.floor(cap))});if(error)throw new Error(error.message);return data;}
export async function setCommunityGroupMemberCap(groupId:string,cap:number){const {data,error}=await db().rpc('set_community_group_member_cap',{p_group_id:groupId,p_member_cap:Math.max(0,Math.floor(cap))});if(error)throw new Error(error.message);return data;}
export async function updateCommunityGroup(groupId:string,name:string,bio:string){const {data,error}=await db().from('community_groups').update({name,bio}).eq('id',groupId).select('*').single();if(error)throw new Error(error.message);return data;}
export async function deleteCommunityGroup(groupId:string){const {error}=await db().from('community_groups').delete().eq('id',groupId);if(error)throw new Error(error.message);}
export async function closeCommunityPoll(pollId:string){const {data,error}=await db().rpc('close_community_poll',{p_poll_id:pollId});if(error)throw new Error(error.message);return data;}

export async function createCommunityGroup(communityId: string, name: string,bio:string,parentGroupId: string|null) {
  const { data, error } = await db().rpc('create_community_group',{p_community_id:communityId,p_name:name.trim(),p_bio:bio.trim(),p_parent_group_id:parentGroupId});
  if (error) throw new Error(error.message); return data;
}
export async function joinCommunityGroup(groupId: string) {
  const { data, error } = await db().rpc('join_community_group', { p_group_id: groupId });
  if (error) throw new Error(error.message); return data;
}
export async function leaveCommunityGroup(groupId: string) {
  const { data, error } = await db().rpc('leave_community_group', { p_group_id: groupId });
  if (error) throw new Error(error.message); return data;
}
export async function getCommunityFeed(communityId:string,limit=40,offset=0) {
  const {data,error}=await db().rpc('get_community_feed',{p_community_id:communityId,p_scope:'world',p_limit:limit,p_offset:offset});
  if(error)throw new Error(error.message);
  const posts=(data||[]) as any[]; if(!posts.length)return [];
  const authors=await getPublicProfiles([...new Set(posts.map(p=>p.author_id).filter(Boolean))]);
  const byId=new Map(authors.map(p=>[p.id,p]));
  return posts.map(p=>({...p,author:byId.get(p.author_id)||null}));
}
export async function getCommunityGroupPosts(communityId:string,groupId:string,limit=40) {
  const {data,error}=await db().from('posts').select('*').eq('community_id',communityId).eq('origin_group_id',groupId).is('deleted_at',null).order('created_at',{ascending:false}).limit(limit);
  if(error)throw new Error(error.message);const rows=data||[];const authors=await getPublicProfiles([...new Set<string>(rows.map((p:any)=>String(p.author_id||'')).filter(Boolean))]);const byId=new Map(authors.map(p=>[p.id,p]));return rows.map((p:any)=>({...p,author:byId.get(p.author_id)||null}));
}
export async function getCommunityGroupMessages(groupId:string) {
  const {data,error}=await db().from('community_group_messages').select('*').eq('group_id',groupId).is('deleted_at',null).gt('expires_at',new Date().toISOString()).order('is_pinned',{ascending:false}).order('created_at',{ascending:true}).limit(200);
  if(error)throw new Error(error.message);const rows=data||[];const profiles=await getPublicProfiles([...new Set<string>(rows.map((m:any)=>m.sender_id).filter(Boolean))]);const byId=new Map(profiles.map(p=>[p.id,p]));return rows.map((m:any)=>({...m,author:byId.get(m.sender_id)||null}));
}
export async function sendCommunityGroupMessage(groupId:string,body:string) {
  const {data,error}=await db().from('community_group_messages').insert({group_id:groupId,sender_id:me(),body:body.trim()}).select('*').single();
  if(error)throw new Error(error.message);return {...data,author:await getPublicProfileById(data.sender_id).catch(()=>null)};
}
export async function editCommunityGroupMessage(messageId:string,body:string) {
  const {data,error}=await db().rpc('edit_community_group_message',{p_message_id:messageId,p_body:body.trim()});
  if(error)throw new Error(error.message);return data;
}
export async function pinCommunityGroupMessage(messageId:string,pinned:boolean) {
  const {data,error}=await db().rpc('pin_community_group_message',{p_message_id:messageId,p_pinned:pinned});
  if(error)throw new Error(error.message);return data;
}
export async function deleteCommunityGroupMessage(messageId:string) {
  const {data,error}=await db().rpc('delete_community_group_message',{p_message_id:messageId});
  if(error)throw new Error(error.message);return data;
}
export async function recordCommunityGroupMessageView(messageId:string) {
  const {data,error}=await db().rpc('record_community_group_message_view',{p_message_id:messageId});
  if(error)throw new Error(error.message);return data;
}
export async function getCommunityGroupMessageViewCount(messageId:string) {
  const {data,error}=await db().rpc('get_community_group_message_view_count',{p_message_id:messageId});
  if(error)throw new Error(error.message);return Number(data||0);
}
export async function getCommunityAnonymousSubmissions(groupId:string) {
  const {data,error}=await db().from('community_anonymous_submissions').select('id,group_id,body,created_at').eq('group_id',groupId).order('created_at',{ascending:false}).limit(500);
  if(error)throw new Error(error.message);return data||[];
}
export async function submitCommunityAnonymousText(groupId:string,body:string) {
  const {data,error}=await db().rpc('submit_community_anonymous_text',{p_group_id:groupId,p_body:body.trim()});
  if(error)throw new Error(error.message);return data;
}
export async function setCommunityAnonymousEnabled(groupId:string,enabled:boolean) {
  const {data,error}=await db().rpc('set_community_anonymous_enabled',{p_group_id:groupId,p_enabled:enabled});
  if(error)throw new Error(error.message);return data;
}
export async function getCommunityPolls(groupId:string) {
  const {data,error}=await db().from('community_polls').select('*').eq('group_id',groupId).order('created_at',{ascending:false}).limit(100);
  if(error)throw new Error(error.message);return data||[];
}
async function persistCommunityPoll(groupId:string,question:string,options:string[],visibility:'live'|'after_vote',lifecycle:string,expiresAt:string,origin:'chat'|'page') {
  const payload=options.map((text,index)=>({id:`option-${index+1}`,text}));
  const rpc=origin==='chat'?'create_community_chat_poll':'create_community_poll';
  const {data,error}=await db().rpc(rpc,{p_group_id:groupId,p_question:question,p_options:payload,p_results_visibility:visibility,p_lifecycle:lifecycle,p_expires_at:expiresAt});
  if(error)throw new Error(error.message);return data;
}
// Keep the page and chat creation paths separate so callers cannot accidentally
// select the wrong permission/RPC path through a loosely typed configuration.
export async function createCommunityPoll(groupId:string,question:string,options:string[],visibility:'live'|'after_vote',lifecycle:string,expiresAt:string) {
  return persistCommunityPoll(groupId,question,options,visibility,lifecycle,expiresAt,'page');
}
export async function createCommunityChatPoll(groupId:string,question:string,options:string[],visibility:'live'|'after_vote',lifecycle:string,expiresAt:string) {
  return persistCommunityPoll(groupId,question,options,visibility,lifecycle,expiresAt,'chat');
}
export async function castCommunityPollVote(pollId:string,optionId:string) {
  const {data,error}=await db().rpc('cast_community_poll_vote',{p_poll_id:pollId,p_option_id:optionId});
  if(error)throw new Error(error.message);return data;
}
export async function getCommunityPollResults(pollId:string) {
  const {data,error}=await db().rpc('get_community_poll_results',{p_poll_id:pollId});
  if(error)throw new Error(error.message);return data;
}
export async function setCommunityGroupMessaging(groupId:string,manualAdminOnly:boolean,schedule:any) {
  const {data,error}=await db().rpc('set_community_group_messaging',{p_group_id:groupId,p_manual_admin_only:manualAdminOnly,p_schedule_enabled:Boolean(schedule?.enabled),p_schedule_days:schedule?.days||[],p_lock_time:schedule?.lockTime||null,p_reopen_time:schedule?.reopenTime||null,p_timezone:schedule?.timezone||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'});
  if(error)throw new Error(error.message);return data;
}
export async function getCommunityGroupSettings(groupId:string) {
  const {data,error}=await db().from('community_group_settings').select('*').eq('group_id',groupId).maybeSingle();
  if(error)throw new Error(error.message);return data;
}

export async function getNotifications() {
  const { data, error } = await db().from('notifications').select('*')
    .eq('recipient_id', me()).order('created_at', { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  return data || [];
}
export async function markNotificationRead(id: string) {
  const { error } = await db().from('notifications').update({ read_at: nowIso() })
    .eq('id', id).eq('recipient_id', me());
  if (error) throw new Error(error.message);
}
export async function getChatOverrides() {
  const { data, error } = await db().from('chat_overrides').select('target_id,active_status,last_seen,is_archived,is_favourite,is_pinned,category,labels').eq('user_id',me());
  if (error) throw new Error(error.message);
  return data || [];
}
export async function saveChatOverride(chatId:string,patch:any) {
  const { data, error } = await db().from('chat_overrides').upsert({user_id:me(),target_id:chatId,...patch},{onConflict:'user_id,target_id'}).select('*').single();
  if (error) throw new Error(error.message);
  return data;
}
export async function getMyChatMemberships() {
  const { data, error } = await db().from('chat_members').select('chat_id,role,joined_at')
    .eq('user_id', me()).order('joined_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}
export async function getChatRequests() {
  const userId = me();
  const { data, error } = await db().from('chat_requests').select('*')
    .or(`recipient_id.eq.${userId},sender_id.eq.${userId}`).order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}
export async function createChatRequest(recipientId: string,initialMessage:string) {
  const words=initialMessage.trim().split(/\s+/).filter(Boolean);
  if(!words.length||words.length>100)throw new Error('Message requests must contain 1–100 words.');
  const { data, error } = await db().rpc('create_chat_request', { p_recipient_id: recipientId,p_initial_message:initialMessage.trim() });
  if (error) throw new Error(error.message);
  return data;
}
export async function resolveChatRequest(requestId: string, accept: boolean) {
  const { data, error } = await db().rpc('resolve_chat_request', { p_request_id: requestId, p_accept: accept });
  if (error) throw new Error(error.message);
  return data;
}
export async function createChat(kind: 'direct'|'group', memberIds: string[]) {
  const { data, error } = await db().rpc('create_chat_with_members', { p_kind: kind, p_member_ids: [...new Set([...memberIds, me()])] });
  if (error) throw new Error(error.message);
  return data;
}
export async function getChatMembers(chatId: string) {
  const { data, error } = await db().from('chat_members').select('chat_id,user_id,role,joined_at')
    .eq('chat_id', chatId).order('joined_at', { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}
export async function addChatMember(chatId:string,userId:string) {
  const { data, error } = await db().rpc('add_chat_member', { p_chat_id:chatId, p_user_id:userId });
  if (error) throw new Error(error.message);
  return data;
}
export async function removeChatMember(chatId:string,userId:string) {
  const { data, error } = await db().rpc('remove_chat_member', { p_chat_id:chatId, p_user_id:userId });
  if (error) throw new Error(error.message);
  return data;
}
export async function renameGroupChat(chatId: string, name: string) {
  const { data, error } = await db().rpc('rename_group_chat', { p_chat_id: chatId, p_name: name.trim() });
  if (error) throw new Error(error.message);
  return data;
}
export async function setGroupAnonymousMode(chatId: string, enabled: boolean) {
  const { data, error } = await db().rpc('set_group_anonymous_messages', { p_chat_id: chatId, p_enabled: enabled });
  if (error) throw new Error(error.message);
  return data;
}
export async function getChatAnnouncements(chatId: string) {
  const { data, error } = await db().from('chat_announcements').select('*')
    .eq('chat_id', chatId).order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}
export async function createChatAnnouncement(chatId: string, body: string) {
  const { data, error } = await db().from('chat_announcements')
    .insert({ chat_id: chatId, author_id: me(), body: body.trim() }).select('*').single();
  if (error) throw new Error(error.message);
  return data;
}
