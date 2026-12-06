use crate::faith;
use crate::store::{SearchResults, Store};
use crate::{App, Message, Popover};
use iced::Task;

#[derive(Default)]
pub(crate) struct SearchState {
    pub(crate) query: String,
    pub(crate) results: SearchResults,
    pub(crate) generation: u64,
    pub(crate) searching: bool,
    pub(crate) submit_when_ready: bool,
    pub(crate) scope: Option<String>,
}

impl App {
    pub(crate) fn begin_search(&mut self) -> Task<Message> {
        self.search.generation += 1;
        let generation = self.search.generation;
        self.search.submit_when_ready = false;
        self.search.results = SearchResults::default();
        if self.search.query.trim().is_empty() {
            self.search.searching = false;
            return Task::none();
        }
        let Some(store) = &self.store else {
            return Task::none();
        };
        let path = store.scripture_path.clone();
        let query = self.search.query.clone();
        let scope = self.search.scope.clone();
        let bible_only = !self.show_lds();
        self.search.searching = true;
        Task::perform(
            async move { Store::search(&path, &query, scope.as_deref(), bible_only) },
            move |r| Message::SearchDone(generation, r),
        )
    }

    pub(crate) fn search_input(&mut self, query: String) -> Task<Message> {
        self.search.query = query;
        self.begin_search()
    }

    pub(crate) fn submit_search(&mut self) -> Task<Message> {
        if self.search.searching {
            self.search.submit_when_ready = true;
            return Task::none();
        }
        if let Some(hit) = self.search.results.hits.first() {
            return self.navigate(hit.location.clone(), Some(hit.verse));
        }
        Task::none()
    }

    pub(crate) fn search_done(
        &mut self,
        generation: u64,
        result: Result<SearchResults, String>,
    ) -> Task<Message> {
        if generation != self.search.generation {
            return Task::none();
        }
        self.search.searching = false;
        let submit = std::mem::take(&mut self.search.submit_when_ready);
        if let Some(r) = self.report(result) {
            self.search.results = r;
            if submit
                && self.popover == Some(Popover::Search)
                && let Some(hit) = self.search.results.hits.first()
            {
                return self.navigate(hit.location.clone(), Some(hit.verse));
            }
        }
        Task::none()
    }

    pub(crate) fn search_scope(&mut self, scope: Option<String>) -> Task<Message> {
        self.search.scope = scope;
        self.begin_search()
    }

    pub(crate) fn clear_lds_search_scope(&mut self) {
        if self
            .search
            .scope
            .as_deref()
            .is_some_and(faith::is_lds_volume)
        {
            self.search.scope = None;
        }
    }
}
