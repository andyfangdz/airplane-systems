#include <stdint.h>
#include <stddef.h>
// Consumes the caller's buffer synchronously. Nonzero on success.
int32_t airplane_sim(uint32_t operation, double *words, size_t count);

static inline int32_t airplane_engine(double *words, size_t count) {
    return airplane_sim(1, words, count);
}
