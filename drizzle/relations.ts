import { relations } from "drizzle-orm/relations";
import { user, tracks, session, account, mixes, playlists, playlistTracks } from "./schema";

export const tracksRelations = relations(tracks, ({one, many}) => ({
	user: one(user, {
		fields: [tracks.userId],
		references: [user.id]
	}),
	playlistTracks: many(playlistTracks),
}));

export const userRelations = relations(user, ({many}) => ({
	tracks: many(tracks),
	sessions: many(session),
	accounts: many(account),
	mixes: many(mixes),
	playlists: many(playlists),
}));

export const sessionRelations = relations(session, ({one}) => ({
	user: one(user, {
		fields: [session.userId],
		references: [user.id]
	}),
}));

export const accountRelations = relations(account, ({one}) => ({
	user: one(user, {
		fields: [account.userId],
		references: [user.id]
	}),
}));

export const mixesRelations = relations(mixes, ({one}) => ({
	user: one(user, {
		fields: [mixes.userId],
		references: [user.id]
	}),
}));

export const playlistsRelations = relations(playlists, ({one, many}) => ({
	user: one(user, {
		fields: [playlists.userId],
		references: [user.id]
	}),
	playlistTracks: many(playlistTracks),
}));

export const playlistTracksRelations = relations(playlistTracks, ({one}) => ({
	playlist: one(playlists, {
		fields: [playlistTracks.playlistId],
		references: [playlists.id]
	}),
	track: one(tracks, {
		fields: [playlistTracks.trackId],
		references: [tracks.id]
	}),
}));