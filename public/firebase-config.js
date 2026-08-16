// firebase-config.js

var firebaseConfig = {
  apiKey: "AIzaSyD2XE3uhdSmtjRix4uMaQFEwdTu3o3oLp0",
  authDomain: "assemblylab.firebaseapp.com",
  projectId: "assemblylab",
  storageBucket: "assemblylab.appspot.com",
  messagingSenderId: "931351426928",
  appId: "1:931351426928:web:493dde7eac800ba15181b5",
  measurementId: "G-ZS5W9R0R9J"
};




firebase.initializeApp(firebaseConfig);


var auth = firebase.auth();
var db = firebase.firestore();