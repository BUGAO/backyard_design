package main

import (
	"log"
	"net/http"
	"os"

	"backyard-design/internal/api"
	"backyard-design/internal/store"
)

func main() {
	dbPath := os.Getenv("GARDEN_DB_PATH")
	if dbPath == "" {
		dbPath = "data/garden.db"
	}
	if err := os.MkdirAll("data", 0755); err != nil {
		log.Fatal(err)
	}
	s, err := store.Open(dbPath)
	if err != nil {
		log.Fatal(err)
	}
	defer s.Close()

	addr := os.Getenv("GARDEN_API_ADDR")
	if addr == "" {
		addr = ":8791"
	}
	log.Printf("garden API listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, api.NewRouter(s)))
}
