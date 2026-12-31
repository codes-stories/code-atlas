package main

import (
	"fmt"

	"example.com/demo/internal/store"
)

// Start boots the application and starts background workers.
func Start(host string, port int) (string, error) {
	fmt.Println("starting", host, port)
	go store.Load(port)
	return "ok", nil
}

func main() {
	_, err := Start("localhost", 8080)
	if err != nil {
		fmt.Println(err)
	}
}
