import { describe, expect, it } from 'vitest';
import { buildInteractionContexts } from '@/lib/people/interaction-context';
import { groupInteractionsByContext, type InteractionDTO } from '@/lib/person-types';
import { folderEventIdentity } from '@/lib/contacts/capture-context';

describe('owned encounter context', () => {
  it('does not count the general context as an event even if a corrupt reference is present', () => {
    expect(folderEventIdentity({_id:'general',eventId:'not-a-real-event',implicit:true})).toBeNull();
    expect(folderEventIdentity({_id:'folder',eventId:'event'})).toBe('event');
    expect(folderEventIdentity({_id:'manual'})).toBe('manual');
  });
  it('keeps a saved folder label without linking to a pruned event', () => {
    const [group] = groupInteractionsByContext([{_id:'met',kind:'met',at:'2026-10-27',eventId:'pruned',eventTitle:null,
      context:{folderId:'owned-folder',label:'Saved event name',withoutEvent:false}}]);
    expect(group.title).toBe('Saved event name');
    expect(group.linkHref).toBe('/folders/owned-folder');
  });
  it('links a still-available event rather than its folder', () => {
    const [group] = groupInteractionsByContext([{_id:'met',kind:'met',at:'2026-10-27',eventId:'event',eventTitle:'Live event',
      context:{folderId:'owned-folder',label:'Saved event name',withoutEvent:false}}]);
    expect(group.linkHref).toBe('/events/event');
  });
  it('retains a manually named event without a corpus Event and scopes both hops by owner', () => {
    const contexts = buildInteractionContexts('owner', [
      {_id:'capture',userId:'owner',folderId:'folder'},
      {_id:'other-capture',userId:'other',folderId:'folder'},
      {_id:'wrong-folder',userId:'owner',folderId:'other-folder'},
    ], [
      {_id:'folder',userId:'owner',name:'Community evening'},
      {_id:'other-folder',userId:'other',name:'Private event'},
    ]);
    expect([...contexts.entries()]).toEqual([['capture',{folderId:'folder',label:'Community evening',withoutEvent:false}]]);
  });
  it('labels the implicit context without presenting it as a real event', () => {
    expect(buildInteractionContexts('owner',[{_id:'capture',userId:'owner',folderId:'folder'}],
      [{_id:'folder',userId:'owner',name:'Not at an event',implicit:true}]).get('capture'))
      .toEqual({folderId:'folder',label:'Not at an event',withoutEvent:true});
  });
  it('groups two manual event folders separately while keeping general notes together', () => {
    const row = (id:string,context?:InteractionDTO['context']):InteractionDTO => ({_id:id,kind:'met',at:'2026-10-27T12:00:00Z',context});
    const groups=groupInteractionsByContext([
      row('a',{folderId:'a',label:'First event',withoutEvent:false}),
      row('b',{folderId:'b',label:'Second event',withoutEvent:false}),
      row('c',{folderId:'general',label:'Not at an event',withoutEvent:true}),
      {...row('note'),kind:'note'},
    ]);
    expect(groups.map(group=>[group.title,group.items.length])).toEqual([['First event',1],['Second event',1],['Not at an event',2]]);
  });
});
