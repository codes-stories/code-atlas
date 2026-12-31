%% @doc
%% Public API for the key-value store with typed specs.
-module(api).

-export([fetch/1, store/2]).

-spec fetch(Key :: binary()) -> {ok, binary()} | {error, not_found}.
fetch(Key) ->
    kv_store:get(Key).

-spec store(Key :: binary(), Value :: term()) -> ok.
store(Key, Value) ->
    kv_store:put(Key, Value).
