import { initializeApp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyDDgsU1cU61F9_OZcXg06g3tP8lM3nA7DY",
  authDomain: "pdm-data.firebaseapp.com",
  databaseURL: "https://pdm-data-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "pdm-data",
  storageBucket: "pdm-data.firebasestorage.app",
  messagingSenderId: "837996939419",
  appId: "1:837996939419:web:b2cbc07eab698713b8de3e",
  measurementId: "G-YCH5FPE5BQ"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);
export const EMAIL_DOMAIN = "@pdm.local";