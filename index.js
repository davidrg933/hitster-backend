import "dotenv/config";
import express from "express";
import cors from "cors";
import SpotifyWebApi from "spotify-web-api-node";
import axios from "axios";
import querystring from "querystring";

const app = express();
app.use(cors());

// EL PUERTO debe ser dinámico para Railway
const PORT = process.env.PORT || 3001;

const spotifyApi = new SpotifyWebApi({
  clientId: process.env.SPOTIFY_CLIENT_ID,
  clientSecret: process.env.SPOTIFY_CLIENT_SECRET,
  // Esta URL la actualizaremos en el Dashboard de Spotify luego
  redirectUri: process.env.REDIRECT_URI || "http://127.0.0.1:3001/callback",
});

async function authenticate() {
  const refreshToken = process.env.SPOTIFY_REFRESH_TOKEN;

  // Verificación de seguridad
  if (!refreshToken) {
    console.error(
      "❌ ERROR: La variable SPOTIFY_REFRESH_TOKEN no está definida en Railway",
    );
    throw new Error("Missing SPOTIFY_REFRESH_TOKEN");
  }

  try {
    spotifyApi.setRefreshToken(refreshToken);
    const data = await spotifyApi.refreshAccessToken();
    const accessToken = data.body["access_token"];
    spotifyApi.setAccessToken(accessToken);
    return accessToken;
  } catch (err) {
    console.error("❌ Error de autenticación en Spotify:", err.message);
    throw err;
  }
}

// Rutas 1 y 2 se quedan igual por si necesitas resetear el refresh token
app.get("/login", (req, res) => {
  const scope =
    "playlist-read-private user-modify-playback-state user-read-playback-state streaming user-read-email user-read-private user-library-read";
  res.redirect(
    "https://accounts.spotify.com/authorize?" +
      querystring.stringify({
        response_type: "code",
        client_id: process.env.SPOTIFY_CLIENT_ID,
        scope: scope,
        redirect_uri: spotifyApi.getRedirectURI(),
      }),
  );
});

app.get("/callback", async (req, res) => {
  const code = req.query.code || null;
  try {
    const response = await axios({
      method: "post",
      url: "https://accounts.spotify.com/api/token",
      data: querystring.stringify({
        code: code,
        redirect_uri: spotifyApi.getRedirectURI(),
        grant_type: "authorization_code",
      }),
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        Authorization:
          "Basic " +
          Buffer.from(
            process.env.SPOTIFY_CLIENT_ID +
              ":" +
              process.env.SPOTIFY_CLIENT_SECRET,
          ).toString("base64"),
      },
    });
    console.log("NUEVO REFRESH TOKEN:", response.data.refresh_token);
    res.send("Token obtenido. Guárdalo en tu .env si es necesario.");
  } catch (error) {
    res.send("Error");
  }
});

// Ruta de canciones (Mazo completo con paginación)
app.get("/api/all-songs", async (req, res) => {
  try {
    const currentToken = await authenticate();
    let allTracks = [];
    let offset = 0;
    let limit = 100;
    let total = 1;

    while (allTracks.length < total) {
      const response = await spotifyApi.getPlaylistTracks(
        process.env.PLAYLIST_ID,
        { offset, limit },
      );
      total = response.body.total;
      const items = response.body?.items?.items || response.body?.items || [];
      allTracks = allTracks.concat(items);
      offset += limit;
      if (offset > 2000) break;
    }

    const fullDeck = allTracks
      .map((entry) => entry.track || entry.item || entry)
      .filter((t) => t && t.name && t.album)
      .map((track) => ({
        id: track.id,
        title: track.name,
        artist: track.artists[0]?.name || "Artista desconocido",
        year: parseInt(track.album.release_date.split("-")[0]),
        uri: track.uri,
        image: track.album.images[0]?.url || "",
        token: currentToken,
      }));

    res.json(fullDeck);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/refresh-token", async (req, res) => {
  try {
    const accessToken = await authenticate();
    res.json({ token: accessToken });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(PORT, () => console.log(`🚀 Servidor en puerto ${PORT}`));
