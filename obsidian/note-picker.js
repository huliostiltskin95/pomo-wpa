import {taskNote} from './task-syntax.js';
import {Modal, Notice} from 'obsidian';

const fold = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
const safeLabel = text => String(text).replace(/[\r\n|\[\]]/g, ' ').trim();

export class SessionNotePicker extends Modal {
  constructor(app, save, tasks) {
    super(app);
    this.save = save;this.tasks=tasks;
    this.activeFile = app.workspace.getActiveFile?.() || app.workspace.getMostRecentLeaf?.()?.view?.file;
  }

  onOpen() {
    this.contentEl.addClass('tempvs-picker');
    this.files = (this.app.vault?.getMarkdownFiles?.() || []).map(file => {
      const meta = this.app.metadataCache?.getFileCache(file)?.frontmatter || {};
      const title = String(meta.title || file.basename);
      const aliases = [].concat(meta.aliases || meta.alias || []);
      return {file, title, search: fold([title, file.path, ...aliases].join(' '))};
    });
    this.searchFiles();
  }

  choice(parent, title, action, subtitle) {
    const button = parent.createEl('button', {attr:{type:'button'}});
    button.createSpan({text:title});
    if (subtitle) button.createEl('small', {text:subtitle});
    button.onclick = action;
    return button;
  }

  searchFiles() {
    const el = this.contentEl;
    el.empty();
    el.createEl('h3', {text:'Collega nota'});
    const input = el.createEl('input', {attr:{type:'search', 'aria-label':'Cerca nota', placeholder:'Titolo, alias, nome file o [[wikilink]]'}});
    const results = el.createDiv({cls:'tempvs-picker-results'});
    const render = () => {
      results.empty();
      const query = input.value.trim();
      if (query.startsWith('[[')) {
        this.choice(results, 'Collega wikilink', () => this.commit(query), query);
        return;
      }
      const words = fold(query).split(/\s+/);
      const active = this.files.find(entry => entry.file.path === this.activeFile?.path);
      if (!query && active) this.choice(results, 'Usa la nota aperta', () => this.linkFile(active), active.title);
      const taskMatches=[];
      if(this.tasks)for(const [path,tasks] of this.tasks.files){
        for(const t of tasks)if(!t.done&&!t.error&&words.every(w=>fold(path+' '+t.title).includes(w)))taskMatches.push(t);
      }
      for(const task of taskMatches.slice(0,30))this.choice(results,'⌚ '+task.title,async()=>{
        try{const ref=taskNote(await this.tasks.identify(task));await this.commit('[['+ref.path+'|'+ref.label+']]');}
        catch(error){new Notice(error.message);}
      },task.path);
      const matches = this.files.filter(entry => words.every(word => entry.search.includes(word)));
      for (const entry of matches.slice(0, 50)) {
        const row = results.createDiv();
        this.choice(row, entry.title, () => this.linkFile(entry), entry.file.path);
        if (this.app.metadataCache?.getFileCache(entry.file)?.headings?.length)
          this.choice(row, 'Sezioni di ' + entry.title, () => this.selectFile(entry));
      }
      if (!matches.length&&!taskMatches.length) results.createEl('p', {text:'Nessuna nota trovata.'});
      if (matches.length > 50) results.createEl('small', {text:'Affina la ricerca per vedere altri risultati.'});
    };
    input.oninput = render;
    input.onkeydown = event => {
      if (event.key === 'Enter') results.querySelector('button')?.click();
      if (event.key === 'ArrowDown') { event.preventDefault(); results.querySelector('button')?.focus(); }
    };
    render();
    input.focus();
  }

  linkFile({file, title}) {
    return this.commit('[[' + file.path.replace(/\.md$/i, '') + '|' + safeLabel(title) + ']]');
  }

  selectFile({file, title}) {
    const path = file.path.replace(/\.md$/i, '');
    const link = (target, label) => this.commit('[[' + target + '|' + safeLabel(label) + ']]');
    const headings = this.app.metadataCache?.getFileCache(file)?.headings || [];
    if (!headings.length) return link(path, title);
    const el = this.contentEl;
    el.empty();
    el.createEl('h3', {text:title});
    this.choice(el, 'Collega nota intera', () => link(path, title)).focus();
    const results = el.createDiv({cls:'tempvs-picker-results'});
    for (const {heading, level} of headings) {
      this.choice(results, heading, () => link(path + '#' + heading, heading), 'H' + level);
    }
    this.choice(el, 'Torna alla ricerca', () => this.searchFiles());
  }

  async commit(value) {
    if (this.saving) return;
    this.saving = true;
    try { await this.save(value); this.close(); }
    catch (error) { new Notice(error.message); }
    finally { this.saving = false; }
  }

  onClose() { this.contentEl.empty(); this.files = []; }
}
